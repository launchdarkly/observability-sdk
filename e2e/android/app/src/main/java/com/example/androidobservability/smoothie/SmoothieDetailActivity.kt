package com.example.androidobservability.smoothie

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import com.example.androidobservability.R
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.launchdarkly.observability.api.ldId
import com.launchdarkly.observability.api.ldUnmask
import com.launchdarkly.observability.client.screen.LDScreenNameProvider

/** Level two: one product, with a full-size image and the purchase button. */
class SmoothieDetailActivity : PushActivity(), LDScreenNameProvider {

    override val ldScreenName: String = "/smoothie-detail"
    override val ldScreenCategory: String = "Catalog"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_smoothie_detail)

        val item = SmoothieCatalog.find(intent.getStringExtra(SmoothieCatalog.EXTRA_SMOOTHIE_ID))

        // The whole product page is exempt from the app-wide masking in BaseApplication (images,
        // `smoothieTitle`), so the full-size photo and its copy are visible in the recording. An
        // explicit ldMask() inside would still win.
        findViewById<View>(R.id.smoothieDetailRoot).ldUnmask()

        findViewById<MaterialToolbar>(R.id.toolbar).apply {
            title = item.title
            setNavigationOnClickListener { finish() }
        }
        SmoothieCatalog.loadImage(this, item)?.let {
            findViewById<ImageView>(R.id.smoothieImage).setImageBitmap(it)
        }
        findViewById<TextView>(R.id.smoothieName).text = item.title
        findViewById<MaterialButton>(R.id.purchaseButton).apply {
            text = getString(R.string.smoothie_purchase_button, item.title)
            ldId("purchase.${item.id}")
            setOnClickListener {
                startActivity(
                    Intent(this@SmoothieDetailActivity, SmoothiePurchaseActivity::class.java)
                        .putExtra(SmoothieCatalog.EXTRA_SMOOTHIE_ID, item.id)
                )
            }
        }
    }
}
