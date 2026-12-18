package de.tutao.tutashared

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import androidx.core.net.toUri
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingFlowParams.ProductDetailsParams.SubscriptionProductReplacementParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import de.tutao.tutashared.error.MobilePaymentError
import de.tutao.tutashared.ipc.DataWrapper
import de.tutao.tutashared.ipc.MobilePaymentResult
import de.tutao.tutashared.ipc.MobilePaymentSubscriptionOwnership
import de.tutao.tutashared.ipc.MobilePaymentsFacade
import de.tutao.tutashared.ipc.MobilePlanPrice

internal fun getSubscriptionReplacementMode(
	oldProductId: String,
	newProductId: String,
): Int {
	return if (oldProductId == newProductId) {
		SubscriptionProductReplacementParams.ReplacementMode.WITHOUT_PRORATION
	} else if (newProductId.endsWith(".legend")) {
		SubscriptionProductReplacementParams.ReplacementMode.CHARGE_PRORATED_PRICE
	} else {
		SubscriptionProductReplacementParams.ReplacementMode.DEFERRED
	}
}

class AndroidMobilePaymentsFacade(val activity: Activity, val app: AppType) : MobilePaymentsFacade {
	val billingClient: TutaoBillingClient = TutaoBillingClient(activity)

	// Handles plan changes as well as new subscriptions.
	override suspend fun requestSubscriptionToPlan(
		plan: String,
		interval: Long,
		customerIdBytes: DataWrapper,
		foreignKey: String?,
	): MobilePaymentResult {
		val planPrefix = getPlanPrefix()
		val productId = when (plan) {
			"legend",
			"revolutionary" -> "$planPrefix.$plan"

			else -> error("Unsupported plan: $plan")
		}

		val basePlanId = when (interval) {
			1L -> "monthly"
			12L -> "yearly"
			else -> error("Unsupported interval: $interval")
		}

		val productDetails = billingClient.queryProduct(productId)

		val accountId = customerIdBytes.toObfuscatedAccountId()
		val currentPurchases = billingClient.queryPurchases(
			QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS)
				.includeSuspendedSubscriptions(true).build()
		).filter {
			it.purchaseState == Purchase.PurchaseState.PURCHASED &&
					if (foreignKey != null) {
						it.purchaseToken == foreignKey
					} else {
						it.accountIdentifiers?.obfuscatedAccountId == accountId
					}
		}
		val currentPurchase = currentPurchases.singleOrNull()
		if (currentPurchases.size > 1) error("Multiple subscriptions found for this account")
		if (foreignKey != null && currentPurchase == null) error("Could not find subscription to replace")
		val offerDetails = productDetails.getSubscriptionOffer(basePlanId)
		if (currentPurchase != null) {
			return replaceSubscription(productId, accountId, productDetails, offerDetails, currentPurchase)
		}

		val productDetailsParams = BillingFlowParams.ProductDetailsParams.newBuilder()
			.setProductDetails(productDetails)
			.setOfferToken(offerDetails.offerToken)
			.build()

		val billingFlowParams =
			BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(productDetailsParams))
				.setObfuscatedAccountId(customerIdBytes.toObfuscatedAccountId()).build()

		return billingClient.launchBillingFlow(billingFlowParams)
	}

	private suspend fun replaceSubscription(
		productId: String,
		accountId: String,
		productDetails: ProductDetails,
		offerDetails: ProductDetails.SubscriptionOfferDetails,
		currentPurchase: Purchase,
	): MobilePaymentResult {
		val oldProductId = currentPurchase.products.single()
		val mode = getSubscriptionReplacementMode(oldProductId, productId)
		val productDetailsParams = BillingFlowParams.ProductDetailsParams.newBuilder()
			.setProductDetails(productDetails)
			.setOfferToken(offerDetails.offerToken)
			.setSubscriptionProductReplacementParams(
				SubscriptionProductReplacementParams.newBuilder().setOldProductId(oldProductId).setReplacementMode(mode)
					.build()
			).build()
		val billingFlowParams = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(productDetailsParams))
			.setObfuscatedAccountId(accountId)
			.setSubscriptionUpdateParams(
				BillingFlowParams.SubscriptionUpdateParams.newBuilder()
					.setOldPurchaseToken(currentPurchase.purchaseToken).build()
			).build()
		return billingClient.launchBillingFlow(billingFlowParams)
	}

	override suspend fun getPlanPrices(): List<MobilePlanPrice> {
		val prefix = getPlanPrefix()
		val products = listOf("$prefix.legend", "$prefix.revolutionary").map { productId ->
			QueryProductDetailsParams.Product.newBuilder()
				.setProductId(productId)
				.setProductType(BillingClient.ProductType.SUBS)
				.build()
		}

		val params = QueryProductDetailsParams.newBuilder()
			.setProductList(products)
			.build()

		return billingClient.queryProductDetails(params)
	}

	override suspend fun showSubscriptionConfigView() {
		val params = QueryPurchasesParams.newBuilder()
			.setProductType(BillingClient.ProductType.SUBS)
			.includeSuspendedSubscriptions(true)
			.build()
		val purchases = try {
			billingClient.queryPurchases(params)
		} catch (_: MobilePaymentError) {
			null
		}
		val productId = purchases.orEmpty()
			.filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }
			.flatMap { it.products }
			.distinct()
			.singleOrNull()
		val uri = "https://play.google.com/store/account/subscriptions".toUri().buildUpon()
			.apply { if (purchases != null) appendQueryParameter("package", activity.packageName) }
			.apply { if (productId != null) appendQueryParameter("sku", productId) }
			.build()
		try {
			val myIntent = Intent(Intent.ACTION_VIEW, uri)
			activity.startActivity(myIntent)

		} catch (e: ActivityNotFoundException) {
			e.printStackTrace()
		}
	}

	override suspend fun queryExternalSubscriptionOwnership(foreignKey: String?): MobilePaymentSubscriptionOwnership {

		val params = QueryPurchasesParams.newBuilder()
			.setProductType(BillingClient.ProductType.SUBS)
			.includeSuspendedSubscriptions(true)
			.build()
		val purchases = try {
			billingClient.queryPurchases(params)
		} catch (e: Throwable) {
			println("failed to query purchases: $e")
			return MobilePaymentSubscriptionOwnership.UNKNOWN
		}
		if (purchases.isEmpty()) return MobilePaymentSubscriptionOwnership.NO_SUBSCRIPTION

		return if (foreignKey != null && purchases.any { purchase ->
				purchase.purchaseState == Purchase.PurchaseState.PURCHASED &&
						purchase.purchaseToken == foreignKey
			}) {
			MobilePaymentSubscriptionOwnership.OWNER
		} else {
			MobilePaymentSubscriptionOwnership.NOT_OWNER
		}
	}

	override suspend fun isExternalSubscriptionRenewalEnabled(): Boolean {
		val params = QueryPurchasesParams.newBuilder()
			.setProductType(BillingClient.ProductType.SUBS)
			.includeSuspendedSubscriptions(true)
			.build()

		return billingClient.queryPurchases(params).any { it.isAutoRenewing }
	}

	suspend fun hasPlaystorePayment(): Boolean {
		billingClient.waitForInit()
		return true
	}

	private fun getPlanPrefix(): String {
		val stage = if ("test" in BuildConfig.PACKAGE_NAME) {
			"test"
		} else if ("debug" in BuildConfig.PACKAGE_NAME) {
			"debug"
		} else {
			""
		}

		return when (app) {
			AppType.MAIL -> "${stage}plans"
			AppType.CALENDAR, AppType.DRIVE -> "${stage}plans.${app.name.lowercase()}"
		}
	}
}
