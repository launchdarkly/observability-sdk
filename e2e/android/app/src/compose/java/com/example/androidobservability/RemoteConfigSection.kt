package com.example.androidobservability

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** What is needed to target this app from Remote configurations, and what it received. */
@Composable
fun RemoteConfigSection(onIdentify: (email: String) -> Unit, onReload: () -> Unit) {
    val context = LocalContext.current
    var info by remember { mutableStateOf<RemoteConfigInfo?>(null) }
    var email by rememberSaveable { mutableStateOf("") }

    LaunchedEffect(context) {
        while (true) {
            info = withContext(Dispatchers.IO) {
                RemoteConfigInfo.read(context, BaseApplication.LAUNCHDARKLY_MOBILE_KEY)
            }
            delay(1_000)
        }
    }

    Text(
        text = "Remote configuration",
        style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold),
        modifier = Modifier.padding(bottom = 8.dp)
    )
    HorizontalDivider(modifier = Modifier.padding(bottom = 8.dp))

    info?.let { current ->
        InfoRow("Device key", current.deviceKey, canCopy = true)
        InfoRow("User key", current.userKey, canCopy = true)
        InfoRow("Email", current.email)
        current.otherContexts.forEach { (kind, key) -> InfoRow("$kind key", key, canCopy = true) }
        InfoRow("Backend", BuildConfig.BACKEND_URL)
        Text(
            text = current.status,
            style = MaterialTheme.typography.titleSmall,
            modifier = Modifier
                .padding(vertical = 8.dp)
                .testTag("remote_config.status")
        )
        current.settings.forEach { (label, value) -> InfoRow(label, value) }
    }

    OutlinedTextField(
        value = email,
        onValueChange = { email = it },
        label = { Text("Email") },
        singleLine = true,
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 8.dp)
            .testTag("remote_config.email")
    )
    Row(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.padding(top = 8.dp, bottom = 16.dp)
    ) {
        Button(onClick = { onIdentify(email.trim()) }, enabled = email.isNotBlank()) {
            Text("Identify with email")
        }
        Button(onClick = onReload) {
            Text("Reload settings")
        }
    }
}

@Composable
private fun InfoRow(label: String, value: String?, canCopy: Boolean = false) {
    val clipboard = LocalClipboardManager.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(0.35f)
        )
        Box(modifier = Modifier.weight(0.65f)) {
            SelectionContainer {
                Text(
                    text = value ?: "—",
                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace)
                )
            }
        }
        if (canCopy && value != null) {
            TextButton(onClick = { clipboard.setText(AnnotatedString(value)) }) {
                Text("Copy")
            }
        }
    }
}
