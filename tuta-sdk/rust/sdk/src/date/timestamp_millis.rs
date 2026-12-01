use std::fmt;
use std::fmt::Formatter;
use std::time::{Duration, SystemTime};
use time_tz::OffsetDateTimeExt;
use time_tz::PrimitiveDateTimeExt;

use serde::de::{Error, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use time::error::ComponentRange;
use time::{OffsetDateTime, PrimitiveDateTime, UtcDateTime};
use time_tz::{OffsetResult, Tz};

/// Stores the number of milliseconds since Jan 1st 1970 (i.e. epoch milliseconds).
/// Provides a bunch of utility methods for conversions.
#[derive(Copy, Clone, PartialEq, PartialOrd)]
pub struct TimestampMillis(u64);

pub const DATETIME_STRUCT_NAME: &str = "DateTime";

impl TimestampMillis {
	#[must_use]
	pub fn from_system_time(time: SystemTime) -> Self {
		Self(
			time.duration_since(SystemTime::UNIX_EPOCH)
				.unwrap()
				.as_millis() as u64,
		)
	}

	#[must_use]
	pub const fn from_millis(millis: u64) -> Self {
		Self(millis)
	}

	#[must_use]
	pub const fn from_seconds(seconds: u64) -> Self {
		Self(seconds * 1000)
	}

    #[must_use]
	pub fn from_offset_date_time(offset_date_time: OffsetDateTime) -> TimestampMillis {
		TimestampMillis::from_seconds(offset_date_time.unix_timestamp().unsigned_abs())
	}

	#[must_use]
	pub fn from_primitive_date_time(
		primitive_date_time: &PrimitiveDateTime,
		time_zone: &Tz,
	) -> TimestampMillis {
		match primitive_date_time.assume_timezone(time_zone) {
			OffsetResult::Some(offset_date_time) => {
				TimestampMillis::from_offset_date_time(offset_date_time)
			},
			OffsetResult::Ambiguous(offset_date_time, _) => {
				log::warn!("Event had an ambigious timezone offset because it was scheduled during the doubled \
						hour that occurs when transitioning to daylight savings time");
				TimestampMillis::from_offset_date_time(offset_date_time)
			},
			// If we're in an hour that is invalid because it would be skipped when setting the
			// clocks forward when transitioning to daylight saving time, add 1 hour to the time
			// and retry.  This should result in a valid, unambiguous value
			OffsetResult::None => Self::from_primitive_date_time(
				&(*primitive_date_time + time::Duration::hours(1)),
				time_zone,
			),
		}
	}

	#[must_use]
	pub fn as_system_time(self) -> SystemTime {
		SystemTime::UNIX_EPOCH + Duration::from_millis(self.as_millis())
	}

	#[must_use]
	pub fn as_millis(self) -> u64 {
		self.0
	}

	#[must_use]
	pub fn as_seconds(self) -> u64 {
		self.as_millis() / 1000
	}

	pub fn to_primitive_date_time(
		&self,
		time_zone: &Tz,
	) -> Result<PrimitiveDateTime, ComponentRange> {
		let offset_date_time_utc = OffsetDateTime::from_unix_timestamp(self.as_seconds() as i64)?;
		let offset_date_time = offset_date_time_utc.to_timezone(time_zone);
		Ok(PrimitiveDateTime::new(
			offset_date_time.date(),
			offset_date_time.time(),
		))
	}

	#[must_use]
	pub fn is_after(&self, other: &TimestampMillis) -> bool {
		self.0 > other.0
	}
}

impl fmt::Debug for TimestampMillis {
	fn fmt(&self, f: &mut Formatter<'_>) -> fmt::Result {
		let dt = UtcDateTime::from_unix_timestamp((self.0 / 1000) as i64).unwrap();
		write!(
			f,
			"DateTime {}-{}-{}T{}:{}:{} UTC",
			dt.year(),
			dt.month(),
			dt.day(),
			dt.hour(),
			dt.minute(),
			dt.second()
		)
	}
}

uniffi::custom_newtype!(TimestampMillis, u64);

impl Serialize for TimestampMillis {
	fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
	where
		S: Serializer,
	{
		serializer.serialize_newtype_struct(DATETIME_STRUCT_NAME, &self.as_millis())
	}
}

impl<'de> Deserialize<'de> for TimestampMillis {
	fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
	where
		D: Deserializer<'de>,
	{
		deserializer.deserialize_u64(DateVisitor)
	}
}

struct DateVisitor;

impl Visitor<'_> for DateVisitor {
	type Value = TimestampMillis;

	fn expecting(&self, formatter: &mut Formatter) -> std::fmt::Result {
		formatter.write_str("expecting an u64")
	}

	fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E>
	where
		E: Error,
	{
		Ok(TimestampMillis::from_millis(v))
	}
}

#[cfg(test)]
mod tests {
	use std::time::{Duration, SystemTime};

	#[test]
	fn initializing_datetime_default() {
		let default = crate::date::TimestampMillis::from_millis(0);
		let epoch = crate::date::TimestampMillis::from_system_time(SystemTime::UNIX_EPOCH);
		assert_eq!(default, epoch);
	}

	#[test]
	fn initializing_datetime_timestamp() {
		// 18 September 2024 @ 10:09 UTC
		let timestamp = 1726654153555;
		let systemtime = crate::date::TimestampMillis::from_system_time(
			SystemTime::UNIX_EPOCH + Duration::from_millis(timestamp),
		);
		let millis = crate::date::TimestampMillis::from_millis(timestamp);
		assert_eq!(systemtime, millis);
	}

	#[test]
	fn is_after() {
		let first = crate::date::TimestampMillis::from_millis(10);
		let second = crate::date::TimestampMillis::from_millis(20);
		assert!(second.is_after(&first));
		assert!(!first.is_after(&second));
		assert!(!first.is_after(&first));
	}
}
