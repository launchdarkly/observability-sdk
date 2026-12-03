package com.example.androidobservability.masking

import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.animation.Animation
import android.view.animation.AnimationUtils
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.example.androidobservability.R
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import com.google.android.material.color.MaterialColors
import com.google.android.material.divider.MaterialDivider
import com.google.android.material.materialswitch.MaterialSwitch
import com.launchdarkly.observability.api.ldId
import com.launchdarkly.observability.api.ldMask
import com.launchdarkly.observability.client.screen.LDScreenNameProvider

/**
 * Pushes a screen the way React Native does on Android (react-native-screens, and FragmentManager
 * `setCustomAnimations` generally): both screens live in one window and the pushed one is a sibling
 * view animated with a tween [Animation].
 *
 * A tween only transforms what is drawn; the view's geometry (`getLocationInWindow`,
 * `transformMatrixToGlobal`) stays at the final position for the whole animation. The smoothie
 * Activity transitions never show this because the system animates the window surface while the
 * view tree stays put. The switch replays the same motion with property animators, whose
 * translation and alpha are part of the view's geometry, as a control.
 */
class XMLTweenPushActivity : Activity(), LDScreenNameProvider {

    override val ldScreenName: String = "/tween-push"
    override val ldScreenCategory: String = "Masking"

    private lateinit var container: FrameLayout
    private var details: View? = null
    private var useTween = true
    private var slowMotion = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        container = FrameLayout(this).apply {
            fitsSystemWindows = true
            setBackgroundColor(themeColor(com.google.android.material.R.attr.colorSurface))
            addView(buildHome(), MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(container)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (details != null) pop() else super.onBackPressed()
    }

    private fun push() {
        if (details != null) return
        val screen = buildDetails()
        details = screen
        container.addView(screen, MATCH_PARENT, MATCH_PARENT)

        if (useTween) {
            val animation = AnimationUtils.loadAnimation(this, R.anim.push_enter)
            animation.duration = pushDuration()
            screen.startAnimation(animation)
        } else {
            screen.translationX = container.width.toFloat()
            screen.alpha = HIDDEN_ALPHA
            screen.animate()
                .translationX(0f)
                .alpha(1f)
                .setDuration(pushDuration())
                .setInterpolator(AnimationUtils.loadInterpolator(this, android.R.interpolator.decelerate_cubic))
        }
    }

    private fun pop() {
        val screen = details ?: return
        details = null
        val remove = Runnable { container.removeView(screen) }

        if (useTween) {
            val animation = AnimationUtils.loadAnimation(this, R.anim.pop_exit)
            animation.duration = pushDuration()
            animation.setAnimationListener(object : Animation.AnimationListener {
                override fun onAnimationStart(animation: Animation) = Unit
                override fun onAnimationRepeat(animation: Animation) = Unit
                override fun onAnimationEnd(animation: Animation) {
                    container.post(remove)
                }
            })
            screen.startAnimation(animation)
        } else {
            screen.animate()
                .translationX(container.width.toFloat())
                .alpha(HIDDEN_ALPHA)
                .setDuration(pushDuration())
                .setInterpolator(AnimationUtils.loadInterpolator(this, android.R.interpolator.decelerate_cubic))
                .withEndAction(remove)
        }
    }

    private fun buildHome(): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(toolbar("Tween Push") { finish() })
        addView(ScrollView(context).apply {
            addView(column().apply {
                addView(text(
                    "Pushes a credit card screen inside this window, the way React Native screens do. The screen behind stays put.",
                    com.google.android.material.R.attr.textAppearanceBodyMedium,
                ))
                addView(MaterialSwitch(context).apply {
                    text = "Tween animation (React Native / Fragment)"
                    isChecked = useTween
                    setOnCheckedChangeListener { _, checked -> useTween = checked }
                    ldId("tweenPush.mode")
                }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(16) })
                addView(MaterialSwitch(context).apply {
                    text = "Slow motion (${SLOW_DURATION_MS / 1000} s)"
                    isChecked = slowMotion
                    setOnCheckedChangeListener { _, checked -> slowMotion = checked }
                    ldId("tweenPush.slow")
                }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(8) })
                addView(MaterialButton(context).apply {
                    text = "Open credit card"
                    setOnClickListener { push() }
                    ldId("tweenPush.open")
                }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(16) })
                addView(row("Account owner", "Jane Q. Cardholder"))
                addView(row("Account email", "jane.cardholder@example.com"))
            })
        }, LinearLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    private fun buildDetails(): View = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(themeColor(com.google.android.material.R.attr.colorSurface))
        isClickable = true
        addView(toolbar("Credit Card") { pop() })
        addView(ScrollView(context).apply {
            addView(column().apply {
                addView(card(CARD_DETAILS.mapIndexed { i, (label, value) ->
                    row(label, value, valueOnLeft = i % 2 == 1)
                }))
                addView(header("Transactions"))
                addView(card(List(TRANSACTION_COUNT) { i ->
                    val amount = "\$%d.%02d".format(12 + i * 7 % 180, i * 37 % 100)
                    row(MERCHANTS[i % MERCHANTS.size], amount, valueOnLeft = i % 2 == 1)
                }))
            })
        }, LinearLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    /** An outlined box holding [rows], with a divider between neighbors. */
    private fun card(rows: List<View>) = MaterialCardView(this).apply {
        cardElevation = 0f
        radius = dp(16).toFloat()
        strokeWidth = dp(1)
        strokeColor = themeColor(com.google.android.material.R.attr.colorOutlineVariant)
        setCardBackgroundColor(themeColor(com.google.android.material.R.attr.colorSurfaceContainerLow))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(4), dp(16), dp(4))
            rows.forEachIndexed { i, row ->
                if (i > 0) addView(MaterialDivider(context), MATCH_PARENT, WRAP_CONTENT)
                addView(row, MATCH_PARENT, WRAP_CONTENT)
            }
        })
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(8) }
    }

    private fun toolbar(title: String, onNavigate: () -> Unit) = MaterialToolbar(this).apply {
        this.title = title
        setNavigationIcon(themeResource(androidx.appcompat.R.attr.homeAsUpIndicator))
        setNavigationOnClickListener { onNavigate() }
        layoutParams = LinearLayout.LayoutParams(
            MATCH_PARENT,
            resources.getDimensionPixelSize(themeResource(androidx.appcompat.R.attr.actionBarSize)),
        )
    }

    private fun column() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(8), dp(20), dp(20))
    }

    private fun header(text: String) = text(text, com.google.android.material.R.attr.textAppearanceTitleLarge).apply {
        setPadding(0, dp(20), 0, dp(4))
    }

    private fun text(text: String, appearanceAttr: Int) = TextView(this).apply {
        this.text = text
        setTextAppearance(themeResource(appearanceAttr))
    }

    /**
     * A label and its masked value; [valueOnLeft] puts the mask against the left edge instead of the
     * right. The value hugs its text on a tinted chip so the area expected to be masked is visible.
     */
    private fun row(label: String, value: String, valueOnLeft: Boolean = false) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(10), 0, dp(10))
        val labelView = text(label, com.google.android.material.R.attr.textAppearanceBodyMedium).apply {
            setTextColor(themeColor(com.google.android.material.R.attr.colorOnSurfaceVariant))
            gravity = if (valueOnLeft) Gravity.END else Gravity.START
        }
        val valueView = text(value, com.google.android.material.R.attr.textAppearanceBodyLarge).apply {
            background = GradientDrawable().apply {
                cornerRadius = dp(6).toFloat()
                setColor(themeColor(com.google.android.material.R.attr.colorSecondaryContainer))
            }
            setPadding(dp(8), dp(2), dp(8), dp(2))
            ldMask()
        }
        val valueCell = FrameLayout(context).apply {
            addView(valueView, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply {
                gravity = (if (valueOnLeft) Gravity.START else Gravity.END) or Gravity.CENTER_VERTICAL
            })
        }
        val labelParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f)
        val valueParams = LinearLayout.LayoutParams(0, WRAP_CONTENT, 1.4f)
        if (valueOnLeft) {
            addView(valueCell, valueParams)
            addView(labelView, labelParams)
        } else {
            addView(labelView, labelParams)
            addView(valueCell, valueParams)
        }
    }

    private fun themeResource(attr: Int): Int {
        val value = TypedValue()
        theme.resolveAttribute(attr, value, true)
        return value.resourceId
    }

    private fun themeColor(attr: Int) = MaterialColors.getColor(this, attr, Color.WHITE)

    private fun pushDuration(): Long =
        if (slowMotion) SLOW_DURATION_MS else resources.getInteger(R.integer.push_duration).toLong()

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private companion object {
        const val HIDDEN_ALPHA = 0.3f
        const val TRANSACTION_COUNT = 40
        const val SLOW_DURATION_MS = 3_000L
        val CARD_DETAILS = listOf(
            "Cardholder" to "Jane Q. Cardholder",
            "Number" to "4242 4242 4242 4242",
            "Expiry" to "08/29",
            "CVV" to "123",
            "Billing address" to "1 Market St, San Francisco, CA 94105",
            "Email" to "jane.cardholder@example.com",
            "Phone" to "+1 (415) 555-0123",
        )
        val MERCHANTS = listOf(
            "Blue Bottle Coffee", "Whole Foods", "Lyft", "Apple Store",
            "Shell", "Netflix", "Trader Joe's", "Uber Eats",
        )
    }
}
