# Session replay's view hierarchy mode reads the following through reflection.

# Jetpack Compose: the layout tree, and which modifiers draw. See ComposeInternals and ComposeHierarchyReader.
-keepclassmembers class androidx.compose.ui.node.LayoutNode {
    *** getZSortedChildren();
    *** getInteropView();
    *** getNodes*();
}
-keepclassmembers class androidx.compose.ui.node.NodeChain {
    *** getHead*();
}
-keepclassmembers class androidx.compose.ui.Modifier$Node {
    *** getChild*();
    *** getCoordinator*();
}
-keepclassmembers class androidx.compose.ui.node.DelegatingNode {
    *** getDelegate*();
}
-keepclassmembers class androidx.compose.ui.node.NodeCoordinator {
    *** getLayerBlock();
    *** explicitLayer;
}
-keepnames interface androidx.compose.ui.node.RootForTest
-keepnames class androidx.compose.ui.node.LayoutNode
-keepnames class androidx.compose.ui.node.NodeChain
-keepnames class androidx.compose.ui.node.DelegatingNode
-keepnames class androidx.compose.ui.node.NodeCoordinator
-keepnames class androidx.compose.foundation.BackgroundNode
-keepnames class androidx.compose.foundation.BorderModifierNode
-keepnames class androidx.compose.ui.draw.DrawBackgroundModifier
-keepnames class androidx.compose.ui.draw.PainterNode

# Views of libraries the app may not have. See ViewHierarchyRecorder.
-keepnames class androidx.core.widget.NestedScrollView
-keepnames class androidx.appcompat.widget.SwitchCompat
-keepnames interface com.facebook.react.uimanager.ReactOverflowView
-keepclassmembers class androidx.appcompat.widget.SwitchCompat {
    public android.graphics.drawable.Drawable getTrackDrawable();
    public android.graphics.drawable.Drawable getThumbDrawable();
}
-keepnames class com.google.android.material.materialswitch.MaterialSwitch
-keepclassmembers class com.google.android.material.materialswitch.MaterialSwitch {
    public android.graphics.drawable.Drawable getTrackDrawable();
    public android.graphics.drawable.Drawable getTrackDecorationDrawable();
    public android.graphics.drawable.Drawable getThumbDrawable();
    public android.graphics.drawable.Drawable getThumbIconDrawable();
}
-keepclassmembers class * implements com.facebook.react.uimanager.ReactOverflowView {
    public java.lang.String getOverflow();
}
-keepclassmembers interface com.facebook.react.uimanager.ReactOverflowView {
    public java.lang.String getOverflow();
}
-dontwarn com.facebook.react.uimanager.ReactOverflowView
