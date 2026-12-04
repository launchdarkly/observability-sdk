package com.example.androidobservability

import android.content.Context
import android.text.format.DateFormat
import android.text.format.Formatter
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.File
import java.util.Date

/**
 * What the SDK has left in this app's event directory: the segments holding logs, spans and metrics that were not yet
 * delivered when they were written.
 *
 * Read from the file names, sizes and times alone, and never opened, so looking cannot change what it looks at.
 */
class EventStorageInspector(context: Context) {
    data class Entry(
        val name: String,
        val bytes: Long,
        /** When the segment was opened, which its name says. */
        val opened: Long?,
        val modified: Long,
    ) {
        val isSegment: Boolean get() = opened != null

        /** A segment whose items were all delivered is cut back to its header, or removed. */
        val isEmpty: Boolean get() = isSegment && bytes <= SEGMENT_HEADER_SIZE
    }

    data class Snapshot(val directoryExists: Boolean, val entries: List<Entry>) {
        val summary: String
            get() {
                if (!directoryExists) return "Nothing stored yet"
                val segments = entries.filter { it.isSegment }
                val pending = segments.count { !it.isEmpty }
                return "${segments.size} segment(s), $pending with pending events, ${segments.sumOf { it.bytes }} bytes"
            }
    }

    /** Where the SDK keeps events: the same path `EventStore.defaultDirectory` works out, which is internal to it. */
    val directory = File(File(context.noBackupFilesDir, "com.launchdarkly.observability"), "events")

    fun read(): Snapshot {
        val files = directory.listFiles() ?: return Snapshot(directoryExists = false, entries = emptyList())
        val entries = files.filter { it.isFile }.map {
            Entry(name = it.name, bytes = it.length(), opened = openedAt(it.name), modified = it.lastModified())
        }
        return Snapshot(
            directoryExists = true,
            entries = entries.sortedWith(compareBy<Entry> { it.opened ?: Long.MIN_VALUE }.thenBy { it.name }),
        )
    }

    companion object {
        /** The magic and format version every segment opens with. */
        const val SEGMENT_HEADER_SIZE = 6L

        /** A segment is named for when it was opened: milliseconds since 1970 in 13 digits, a dash and a UUID. */
        private fun openedAt(name: String): Long? {
            val prefix = name.substringBefore('-', "")
            return if (prefix.length == 13) prefix.toLongOrNull() else null
        }
    }
}

@Composable
fun EventStorageSection() {
    val context = LocalContext.current
    val inspector = remember { EventStorageInspector(context.applicationContext) }
    var snapshot by remember { mutableStateOf(EventStorageInspector.Snapshot(false, emptyList())) }

    LaunchedEffect(inspector) {
        while (true) {
            snapshot = withContext(Dispatchers.IO) { inspector.read() }
            delay(1_000)
        }
    }

    Text(
        text = "Event storage",
        style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold),
        modifier = Modifier.padding(top = 16.dp, bottom = 8.dp)
    )
    HorizontalDivider(modifier = Modifier.padding(bottom = 8.dp))

    Text(
        text = snapshot.summary,
        style = MaterialTheme.typography.bodyMedium,
        modifier = Modifier
            .padding(bottom = 8.dp)
            .testTag("storage_summary")
    )
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        snapshot.entries.forEach { entry ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(
                    text = entry.name,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                    color = if (entry.isSegment && !entry.isEmpty) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    text = describe(context, entry),
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = FontFamily.Monospace),
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
    SelectionContainer {
        Text(
            text = inspector.directory.path,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 8.dp, bottom = 16.dp)
        )
    }
}

private fun describe(context: Context, entry: EventStorageInspector.Entry): String {
    val size = if (entry.isEmpty) "empty" else Formatter.formatShortFileSize(context, entry.bytes)
    return "$size · ${DateFormat.getTimeFormat(context).format(Date(entry.modified))}"
}
