package com.example.androidobservability.smoothie

import android.content.Intent
import android.os.Bundle
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.example.androidobservability.R
import com.google.android.material.appbar.MaterialToolbar
import com.launchdarkly.observability.client.screen.LDScreenNameProvider

/**
 * Level one of the smoothie drill-down — list, [SmoothieDetailActivity], [SmoothiePurchaseActivity]
 * — mirroring the Flutter sample's `smoothie_list_page.dart`.
 *
 * Screen names match the Flutter routes and leave out the smoothie id, so every product is
 * grouped under one screen instead of fanning out into one screen per item.
 */
class SmoothieListActivity : PushActivity(), LDScreenNameProvider {

    // Demonstrates customizing the automatic `screen_view` name/category for this Activity.
    override val ldScreenName: String = "/smoothie-list"
    override val ldScreenCategory: String = "Catalog"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_smoothie_list)

        findViewById<MaterialToolbar>(R.id.toolbar).setNavigationOnClickListener { finish() }

        val recyclerView = findViewById<RecyclerView>(R.id.recyclerView)
        recyclerView.layoutManager = LinearLayoutManager(this)
        recyclerView.adapter = SmoothieAdapter(
            smoothies = SmoothieCatalog.items,
            imageLoader = { item -> SmoothieCatalog.loadImage(this, item) },
            onSelect = { item ->
                startActivity(
                    Intent(this, SmoothieDetailActivity::class.java)
                        .putExtra(SmoothieCatalog.EXTRA_SMOOTHIE_ID, item.id)
                )
            }
        )
    }
}
