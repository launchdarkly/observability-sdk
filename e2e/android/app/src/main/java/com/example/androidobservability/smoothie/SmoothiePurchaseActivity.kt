package com.example.androidobservability.smoothie

import android.os.Bundle
import android.widget.ImageView
import android.widget.TextView
import com.example.androidobservability.R
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.google.android.material.snackbar.Snackbar
import com.launchdarkly.observability.api.ldId
import com.launchdarkly.observability.client.screen.LDScreenNameProvider

/** Level three: the deepest screen in the flow, pushed from [SmoothieDetailActivity]. */
class SmoothiePurchaseActivity : PushActivity(), LDScreenNameProvider {

    override val ldScreenName: String = "/smoothie-purchase"
    override val ldScreenCategory: String = "Catalog"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_smoothie_purchase)

        val item = SmoothieCatalog.find(intent.getStringExtra(SmoothieCatalog.EXTRA_SMOOTHIE_ID))

        findViewById<MaterialToolbar>(R.id.toolbar).setNavigationOnClickListener { finish() }
        SmoothieCatalog.loadImage(this, item)?.let {
            findViewById<ImageView>(R.id.smoothieImage).setImageBitmap(it)
        }
        findViewById<TextView>(R.id.smoothieName).text = item.title
        findViewById<MaterialButton>(R.id.confirmButton).apply {
            ldId("purchase.confirm")
            setOnClickListener { view ->
                Snackbar.make(
                    view,
                    getString(R.string.smoothie_being_prepared, item.title),
                    Snackbar.LENGTH_SHORT
                ).show()
            }
        }
    }
}
