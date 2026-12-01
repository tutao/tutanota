use crate::date::TimestampMillis;
use crate::element_value::{ElementValue, ParsedEntity};
use crate::entities::generated::sys::BucketKey;
use crate::entities::generated::tutanota::{Mail, MailAddress};
use crate::entities::Entity;
use crate::metamodel::{AppName, TypeId};
use crate::type_model_provider::TypeModelProvider;
use crate::util::test_utils::{
	create_test_entity, mock_type_model_provider, typed_entity_to_parsed_entity,
};
use crate::GeneratedId;
use crate::{IdTupleGenerated, TypeRef};
use crypto_primitives::aes::InitializationVector;
use crypto_primitives::key::GenericAesKey;

/// Generates and returns an encrypted Mail ParsedEntity. It also returns the decrypted Mail for comparison
#[must_use]
pub fn generate_email_entity(
	session_key: &GenericAesKey,
	iv: &InitializationVector,
	confidential: bool,
	subject: String,
	sender_name: String,
	recipient_name: String,
	bucket_key: Option<BucketKey>,
) -> (ParsedEntity, ParsedEntity) {
	let original_mail = Mail {
		_id: Some(IdTupleGenerated {
			list_id: GeneratedId("O1RT1m6-0R-0".to_string()),
			element_id: GeneratedId("O1RT2Dj----0".to_string()),
		}),
		receivedDate: TimestampMillis::from_millis(1470039025474),
		confidential,
		subject,
		firstRecipient: Some(MailAddress {
			address: "support@yahoo.com".to_owned(),
			name: recipient_name,
			..create_test_entity()
		}),
		sender: MailAddress {
			address: "sender@tutao.de".to_owned(),
			name: sender_name,
			..create_test_entity()
		},
		listUnsubscribe: false,
		bucketKey: bucket_key,
		..create_test_entity()
	};

	let encrypted_mail = typed_entity_to_encrypted_entity(original_mail.clone(), session_key, iv);
	let original_mail = typed_entity_to_parsed_entity(original_mail);

	(encrypted_mail, original_mail)
}

/// Convert a typed entity into an encrypted `ParsedEntity` dictionary type.
///
/// # Panics
///
/// Panics if the resulting entity is invalid and unable to be serialized.
#[must_use]
fn typed_entity_to_encrypted_entity<T: Entity + serde::Serialize>(
	entity: T,
	session_key: &GenericAesKey,
	iv: &InitializationVector,
) -> ParsedEntity {
	let provider = mock_type_model_provider();
	let mut parsed = typed_entity_to_parsed_entity(entity);
	let TypeRef {
		app,
		type_id: type_,
	} = T::type_ref();
	encrypt_test_entity_dict_with_provider(&mut parsed, &provider, app, type_, session_key, iv);
	parsed
}

fn encrypt_test_entity_dict_with_provider(
	entity: &mut ParsedEntity,
	provider: &TypeModelProvider,
	app: AppName,
	type_id: TypeId,
	session_key: &GenericAesKey,
	iv: &InitializationVector,
) {
	let type_ref = TypeRef::new(app, type_id);
	let Some(model) = provider.resolve_client_type_ref(&type_ref) else {
		panic!("Failed to create test entity {app}/{type_id:?}: not in model")
	};

	for (&value_id, value_type) in &model.values {
		let value_id_string: String = value_id.into();
		let value_name = &value_type.name;
		if !value_type.encrypted {
			continue;
		}
		let Some(data) = entity.get_mut(&value_id_string) else {
			continue;
		};
		let encrypt_element_value = |value_to_encrypt: &mut ElementValue| match value_to_encrypt {
			ElementValue::Bytes(b) => {
				*b = session_key
					.encrypt_data(b, iv.to_owned())
					.expect("failed to encrypt bytes");
			},
			ElementValue::Bool(b) => {
				*value_to_encrypt = ElementValue::Bytes(
					session_key
						.encrypt_data(if *b { b"1" } else { b"0" }, iv.clone())
						.expect("failed to encrypt bool"),
				)
			},
			ElementValue::Number(n) => {
				*value_to_encrypt = ElementValue::Bytes(
					session_key
						.encrypt_data(n.to_string().as_bytes(), iv.clone())
						.expect("failed to encrypt bool"),
				)
			},
			ElementValue::String(s) => {
				*value_to_encrypt = ElementValue::Bytes(
					session_key
						.encrypt_data(s.as_bytes(), iv.clone())
						.expect("failed to encrypt bool"),
				)
			},
			_ => unimplemented!(
				"can't encrypt {app}/{type_id:?}.{value_name} => {:?}/{}",
				value_type.value_type,
				value_to_encrypt.type_variant_name()
			),
		};
		match data {
			ElementValue::Null => {},
			ElementValue::Array(arr) => {
				for i in arr {
					encrypt_element_value(i);
				}
			},
			n => encrypt_element_value(n),
		}
	}

	for (&association_id, association_type) in &model.associations {
		let association_id_string: String = association_id.into();
		let Some(ElementValue::Array(data)) = entity.get_mut(&association_id_string) else {
			continue;
		};
		for i in data {
			let ElementValue::Dict(ref mut d) = i else {
				break;
			};
			encrypt_test_entity_dict_with_provider(
				d,
				provider,
				association_type.dependency.unwrap_or(app),
				association_type.ref_type_id,
				session_key,
				iv,
			);
		}
	}
}
