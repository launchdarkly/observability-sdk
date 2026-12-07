package com.example.androidobservability.smoothie

import android.app.Activity
import android.os.Build
import android.os.Bundle
import com.example.androidobservability.R

/**
 * An [Activity] that opens and closes with an iOS-style horizontal push instead of the platform's
 * default activity transition, so the smoothie flow navigates like the iOS and Flutter samples.
 */
abstract class PushActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, R.anim.push_enter, R.anim.push_exit)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, R.anim.pop_enter, R.anim.pop_exit)
        } else {
            @Suppress("DEPRECATION")
            overridePendingTransition(R.anim.push_enter, R.anim.push_exit)
        }
    }

    override fun finish() {
        super.finish()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            @Suppress("DEPRECATION")
            overridePendingTransition(R.anim.pop_enter, R.anim.pop_exit)
        }
    }
}
