package com.spendsense.app.plugins;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import com.android.billingclient.api.*;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.*;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(name = "SpendStore")
public class StorePlugin extends Plugin implements PurchasesUpdatedListener {
    private static final String PRODUCT = "spendsense_pro";
    private BillingClient client;
    private SharedPreferences prefs;
    private ProductDetails details;
    private boolean connecting, paying;
    private int revision;

    @Override public void load() {
        prefs = getContext().getSharedPreferences("play_entitlement", Context.MODE_PRIVATE);
        if ((getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) return;
        client = BillingClient.newBuilder(getContext()).setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection().build();
    }

    private JSObject status(String message) {
        JSObject state = new JSObject();
        state.put("owned", client != null && prefs.getBoolean("owned", false));
        state.put("pending", prefs.getBoolean("pending", false));
        state.put("message", message);
        if (details != null && details.getOneTimePurchaseOfferDetails() != null)
            state.put("price", details.getOneTimePurchaseOfferDetails().getFormattedPrice());
        return state;
    }

    private void emit(String message) {
        notifyListeners("state", status(message));
    }

    @PluginMethod public void refresh(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            call.resolve(status(client == null ? "Available in the Google Play release." : "Checking Google Play..."));
            connect();
        });
    }

    private void connect() {
        if (client == null || connecting || paying) return;
        if (client.isReady()) { query(); return; }
        connecting = true;
        client.startConnection(new BillingClientStateListener() {
            public void onBillingSetupFinished(BillingResult result) {
                connecting = false;
                if (ok(result)) query();
                else emit("Google Play unavailable. Try again later.");
            }
            public void onBillingServiceDisconnected() {
                connecting = false;
                details = null;
                emit("Google Play disconnected.");
            }
        });
    }

    private boolean ok(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private void query() {
        int request = ++revision;
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP).build(), (result, purchases) -> {
                if (revision != request) return;
                if (!ok(result)) { emit("Could not check purchases. Try again later."); return; }
                apply(purchases);
                if (prefs.getBoolean("owned", false) || prefs.getBoolean("pending", false)) return;
                QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(PRODUCT).setProductType(BillingClient.ProductType.INAPP).build();
                client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder()
                    .setProductList(Collections.singletonList(product)).build(), (response, products) -> {
                        if (revision != request) return;
                        details = ok(response) && !products.getProductDetailsList().isEmpty()
                            ? products.getProductDetailsList().get(0) : null;
                        emit(details == null || details.getOneTimePurchaseOfferDetails() == null
                            ? "Offer unavailable on Google Play." : "");
                    });
            });
    }

    private void apply(List<Purchase> purchases) {
        boolean pending = false;
        for (Purchase p : purchases) {
            if (!p.getProducts().contains(PRODUCT) || !getContext().getPackageName().equals(p.getPackageName())) continue;
            if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) pending = true;
            if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) continue;
            prefs.edit().putBoolean("owned", true).putBoolean("pending", false).apply();
            emit("");
            if (!p.isAcknowledged()) {
                client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder()
                    .setPurchaseToken(p.getPurchaseToken()).build(), result -> {
                        if (!ok(result)) emit("Purchase confirmation incomplete. Reconnect and restore purchases.");
                    });
            }
            return;
        }
        prefs.edit().putBoolean("owned", false).putBoolean("pending", pending).apply();
        emit(pending ? "" : "Checking price...");
    }

    @PluginMethod public void buy(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (client == null || !client.isReady() || details == null || paying ||
                prefs.getBoolean("owned", false) || prefs.getBoolean("pending", false)) {
                call.reject("Google Play is unavailable.");
                return;
            }
            BillingFlowParams.ProductDetailsParams.Builder item =
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details);
            String token = details.getOneTimePurchaseOfferDetails().getOfferToken();
            if (token != null && !token.isEmpty()) item.setOfferToken(token);
            paying = true;
            BillingResult result = client.launchBillingFlow(getActivity(), BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(item.build())).build());
            if (!ok(result)) { paying = false; connect(); call.reject("Purchase unavailable."); }
            else call.resolve();
        });
    }

    @Override public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        paying = false;
        ++revision;
        if (ok(result) && purchases != null && !purchases.isEmpty()) apply(purchases);
        else if (result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) connect();
        else emit(result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED
            ? "Purchase cancelled." : "Purchase incomplete. Restore to check.");
    }

    private ReviewInfo review;
    @PluginMethod public void prepareReview(PluginCall call) {
        if (client == null || prefs.getBoolean("review", false)) { call.resolve(); return; }
        ReviewManagerFactory.create(getContext()).requestReviewFlow().addOnCompleteListener(task -> {
            if (task.isSuccessful()) review = task.getResult();
            call.resolve();
        });
    }
    @PluginMethod public void showReview(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (review != null && getActivity().hasWindowFocus() && !paying) {
                prefs.edit().putBoolean("review", true).apply();
                ReviewManagerFactory.create(getContext()).launchReviewFlow(getActivity(), review);
                review = null;
            }
            call.resolve();
        });
    }

    @Override protected void handleOnResume() { connect(); }
    @Override protected void handleOnDestroy() { if (client != null) client.endConnection(); }
}
