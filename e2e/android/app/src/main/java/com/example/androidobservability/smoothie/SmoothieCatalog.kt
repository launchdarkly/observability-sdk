package com.example.androidobservability.smoothie

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory

data class SmoothieItem(
    val title: String,
    val imageFileName: String
) {
    /** Stable id derived from the image name, e.g. `berry-blue`. Used for click ids and lookups. */
    val id: String get() = imageFileName.substringBeforeLast('.')
}

/** Shared by the list, detail and purchase screens. Mirrors the Flutter sample's catalog. */
object SmoothieCatalog {
    const val EXTRA_SMOOTHIE_ID = "smoothie_id"

    val items: List<SmoothieItem> = listOf(
        SmoothieItem("Berry Blue", "berry-blue.jpg"),
        SmoothieItem("Carrot Chops", "carrot-chops.jpg"),
        SmoothieItem("Hulking Lemonade", "hulking-lemonade.jpg"),
        SmoothieItem("Kiwi Cutie", "kiwi-cutie.jpg"),
        SmoothieItem("Lemonberry", "lemonberry.jpg"),
        SmoothieItem("Love You Berry Much", "love-you-berry-much.jpg"),
        SmoothieItem("Mango Jambo", "mango-jambo.jpg"),
        SmoothieItem("One in a Melon", "one-in-a-melon.jpg"),
        SmoothieItem("Papa's Papaya", "papas-papaya.jpg"),
        SmoothieItem("Peanut Butter Cup", "peanut-butter-cup.jpg"),
        SmoothieItem("Piña y Coco", "pina-y-coco.jpg"),
        SmoothieItem("Sailor Man", "sailor-man.jpg"),
        SmoothieItem("That's a S'more", "thats-a-smore.jpg"),
        SmoothieItem("That's Berry Bananas", "thats-berry-bananas.jpg"),
        SmoothieItem("Tropical Blue", "tropical-blue.jpg")
    )

    /** Falls back to the first smoothie when [id] is missing or unknown. */
    fun find(id: String?): SmoothieItem = items.firstOrNull { it.id == id } ?: items.first()

    fun loadImage(context: Context, item: SmoothieItem): Bitmap? =
        context.assets.open("smoothie/images/${item.imageFileName}").use { input ->
            BitmapFactory.decodeStream(input)
        }
}
