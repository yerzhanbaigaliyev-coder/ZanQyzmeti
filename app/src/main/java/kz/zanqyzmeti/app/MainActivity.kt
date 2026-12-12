package kz.zanqyzmeti.app

import android.os.Bundle
import android.view.WindowManager
import android.content.res.Configuration
import android.app.NotificationChannel
import android.app.DownloadManager
import android.app.NotificationManager
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.graphics.BitmapFactory
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.os.Handler
import android.os.Environment
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountBalance
import androidx.compose.material.icons.filled.Assignment
import androidx.compose.material.icons.filled.ChatBubbleOutline
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Gavel
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.text.Collator
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.max
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging

private val Navy = Color(0xFF0D2B5B)
private val Blue = Color(0xFF1769C2)
private val Pale = Color(0xFFF4F7FC)
private val Red = Color(0xFFE32636)
private val SoftBlue = Color(0xFFE8F1FF)

private fun windowBackgroundColor(preset: String): Color = when (preset) {
    "sky" -> Color(0xFFEAF3FF)
    "sand" -> Color(0xFFFBF2E6)
    "mint" -> Color(0xFFEAF6EF)
    "lavender" -> Color(0xFFF1EDFA)
    else -> Pale
}

private suspend fun decodeWallpaperImage(context: Context, uriValue: String): ImageBitmap? =
    withContext(Dispatchers.IO) {
        try {
            val uri = Uri.parse(uriValue)
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, bounds)
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@withContext null
            var sample = 1
            while (max(bounds.outWidth / sample, bounds.outHeight / sample) > 1800) {
                sample *= 2
            }
            val options = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = android.graphics.Bitmap.Config.RGB_565
            }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, options)
            }?.asImageBitmap()
        } catch (_: Exception) {
            null
        }
    }

@Composable
private fun Modifier.userWindowBackground(image: ImageBitmap?, fallback: Color): Modifier {
    return if (image == null) {
        background(fallback)
    } else {
        drawBehind {
            val dstWidth = size.width.toInt().coerceAtLeast(1)
            val dstHeight = size.height.toInt().coerceAtLeast(1)
            val scale = max(dstWidth.toFloat() / image.width, dstHeight.toFloat() / image.height)
            val srcWidth = (dstWidth / scale).toInt().coerceIn(1, image.width)
            val srcHeight = (dstHeight / scale).toInt().coerceIn(1, image.height)
            drawImage(
                image = image,
                srcOffset = IntOffset((image.width - srcWidth) / 2, (image.height - srcHeight) / 2),
                srcSize = IntSize(srcWidth, srcHeight),
                dstSize = IntSize(dstWidth, dstHeight)
            )
            drawRect(Color.White.copy(alpha = 0.70f))
        }
    }
}

private fun parseAppointmentDateTime(value: String): Date? = try {
    SimpleDateFormat("dd.MM.yyyy, HH:mm", Locale("ru")).apply {
        isLenient = false
        timeZone = TimeZone.getDefault()
    }.parse(value.trim())
} catch (_: Exception) { null }

private fun appointmentDateToIso(value: Date): String =
    SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).apply {
        timeZone = TimeZone.getDefault()
    }.format(value)

private fun isoDate(daysAhead: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}.format(Date(System.currentTimeMillis() + daysAhead * 24L * 60L * 60L * 1000L))

private val KAZAKHSTAN_CITIES = listOf(
    "Астана", "Алматы", "Шымкент", "Актау", "Актобе", "Атырау", "Жезказган",
    "Караганда", "Кокшетау", "Конаев", "Костанай", "Кызылорда", "Павлодар",
    "Петропавловск", "Семей", "Талдыкорган", "Тараз", "Туркестан", "Уральск",
    "Усть-Каменогорск", "Экибастуз", "Балхаш", "Жанаозен", "Риддер", "Рудный",
    "Темиртау", "Степногорск", "Кентау", "Сатпаев", "Арыс"
)

private fun pickerDateMillis(value: String): Long? = try {
    SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        isLenient = false
        timeZone = TimeZone.getTimeZone("UTC")
    }.parse(value.take(10))?.time
} catch (_: Exception) { null }

private fun pickerDateValue(millis: Long): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }.format(Date(millis))

private fun pickerDateDisplay(value: String): String = try {
    val date = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
        isLenient = false
        timeZone = TimeZone.getTimeZone("UTC")
    }.parse(value.take(10))
    if (date == null) "" else SimpleDateFormat("dd.MM.yyyy", Locale("ru")).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }.format(date)
} catch (_: Exception) { "" }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CalendarDateField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var showPicker by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = pickerDateDisplay(value).ifBlank { "Нажмите, чтобы выбрать дату" },
        onValueChange = {},
        readOnly = true,
        label = { Text(label) },
        trailingIcon = {
            TextButton(onClick = { showPicker = true }) { Text("Календарь") }
        },
        modifier = modifier.fillMaxWidth(),
        singleLine = true
    )
    if (showPicker) {
        val dateState = rememberDatePickerState(initialSelectedDateMillis = pickerDateMillis(value))
        DatePickerDialog(
            onDismissRequest = { showPicker = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        dateState.selectedDateMillis?.let { onValueChange(pickerDateValue(it)) }
                        showPicker = false
                    },
                    enabled = dateState.selectedDateMillis != null
                ) { Text("Выбрать") }
            },
            dismissButton = { TextButton(onClick = { showPicker = false }) { Text("Отмена") } }
        ) {
            DatePicker(state = dateState)
        }
    }
}

@Composable
private fun CityPickerField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = value,
            onValueChange = { onValueChange(it.take(120)) },
            label = { Text("Город") },
            placeholder = { Text("Выберите или введите город") },
            trailingIcon = { TextButton(onClick = { expanded = true }) { Text("Список") } },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true
        )
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            modifier = Modifier.heightIn(max = 320.dp)
        ) {
            KAZAKHSTAN_CITIES.forEach { cityName ->
                DropdownMenuItem(
                    text = { Text(cityName) },
                    onClick = {
                        onValueChange(cityName)
                        expanded = false
                    }
                )
            }
        }
    }
}

class MainActivity : ComponentActivity() {
    private var notificationTab by mutableStateOf("Главная")

    private fun resolveNotificationTab(source: Intent?): String =
        source?.getStringExtra("destination_tab")?.takeIf {
            it in listOf("Главная", "Заявки", "Жалобы", "Консультации", "Палаты")
        } ?: "Главная"

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        notificationTab = resolveNotificationTab(intent)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Keep the current Compose tree and authenticated session on orientation changes.
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        initializeFirebaseMessaging()
        ensureNotificationChannel()
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7401)
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), 7402)
        }
        notificationTab = resolveNotificationTab(intent)
        setContent { ZanQyzmetiApp(initialTab = notificationTab) }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(
                    "zanqyzmeti_general",
                    "Уведомления Заң Қызметі",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply { description = "Сообщения, заявки и изменения статусов" }
            )
        }
    }

    private fun initializeFirebaseMessaging() {
        val configured = BuildConfig.FIREBASE_API_KEY.isNotBlank() &&
            BuildConfig.FIREBASE_APPLICATION_ID.isNotBlank() &&
            BuildConfig.FIREBASE_PROJECT_ID.isNotBlank() &&
            BuildConfig.FIREBASE_SENDER_ID.isNotBlank()
        if (!configured || FirebaseApp.getApps(this).isNotEmpty()) return
        try {
            val options = FirebaseOptions.Builder()
                .setApiKey(BuildConfig.FIREBASE_API_KEY)
                .setApplicationId(BuildConfig.FIREBASE_APPLICATION_ID)
                .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
                .build()
            FirebaseApp.initializeApp(this, options)
        } catch (error: Exception) {
            android.util.Log.e("ZanQyzmeti", "Firebase initialization skipped", error)
        }
    }
}

/**
 * Small HTTP client for the first MVP. Tokens are deliberately kept in memory,
 * not in plain-text preferences. The user signs in again after restarting the app.
 */
internal object ApiClient {
    @Volatile var token: String? = null
    fun registerPushToken(deviceToken: String) {
        if (deviceToken.isBlank() || token.isNullOrBlank()) return
        call(
            "POST",
            "/api/push-tokens",
            JSONObject().put("token", deviceToken).put("platform", "ANDROID"),
            onSuccess = {},
            onError = {}
        )
    }
    private val executor = Executors.newFixedThreadPool(3)
    private val mainHandler = Handler(Looper.getMainLooper())

    fun download(
        context: Context,
        path: String,
        fileName: String,
        onQueued: () -> Unit,
        onError: (String) -> Unit
    ) {
        val accessToken = token
        if (accessToken.isNullOrBlank()) {
            onError("Войдите в приложение, чтобы скачать документ.")
            return
        }
        executor.execute {
            try {
                val manager = context.applicationContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val request = DownloadManager.Request(Uri.parse(BuildConfig.API_BASE_URL.trimEnd('/') + path)).apply {
                    addRequestHeader("Authorization", "Bearer $accessToken")
                    addRequestHeader("Accept", "application/msword")
                    setTitle(fileName)
                    setDescription("Документ будет сохранён в папку «Загрузки».")
                    setMimeType("application/msword")
                    setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
                    setAllowedOverMetered(true)
                    setAllowedOverRoaming(false)
                }
                manager.enqueue(request)
                mainHandler.post { onQueued() }
            } catch (error: Exception) {
                mainHandler.post { onError(error.message ?: "Не удалось начать загрузку документа.") }
            }
        }
    }

    fun call(
        method: String,
        path: String,
        body: JSONObject? = null,
        onSuccess: (JSONObject) -> Unit,
        onError: (String) -> Unit
    ) {
        executor.execute {
            var connection: HttpURLConnection? = null
            try {
                connection = (URL(BuildConfig.API_BASE_URL.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
                    requestMethod = method
                    connectTimeout = 45000
                    readTimeout = 60000
                    setRequestProperty("Accept", "application/json")
                    token?.let { setRequestProperty("Authorization", "Bearer $it") }
                    if (body != null) {
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json; charset=utf-8")
                        outputStream.use { it.write(body.toString().toByteArray(StandardCharsets.UTF_8)) }
                    }
                }
                val code = connection.responseCode
                val stream = if (code in 200..299) connection.inputStream else connection.errorStream
                val text = stream?.bufferedReader(StandardCharsets.UTF_8)?.use { it.readText() }.orEmpty()
                val json = if (text.isBlank()) JSONObject() else JSONObject(text)
                if (code !in 200..299) {
                    throw IllegalStateException(json.optString("message").ifBlank { "Ошибка сервера: HTTP $code" })
                }
                mainHandler.post { onSuccess(json) }
            } catch (error: Exception) {
                val message = error.message ?: "Не удалось связаться с сервером."
                mainHandler.post { onError(message) }
            } finally {
                connection?.disconnect()
            }
        }
    }
}

private fun JSONArray?.objects(): List<JSONObject> {
    if (this == null) return emptyList()
    return (0 until length()).mapNotNull { index -> optJSONObject(index) }
}

private fun verificationStatusLabel(value: String): String = when (value.uppercase(Locale.ROOT)) {
    "PENDING" -> "Ожидает решения палаты"
    "VERIFIED" -> "Подтверждён палатой"
    "REJECTED" -> "Отклонён палатой"
    else -> value.ifBlank { "Не проверен" }
}

private fun statusLabel(value: String): String = when (value.uppercase(Locale.ROOT)) {
    "NEW" -> "Новая"
    "ANSWERED" -> "Ответ палаты направлен"
    "IN_REVIEW" -> "На рассмотрении"
    "UNDER_REVIEW" -> "На рассмотрении"
    "RESOLVED" -> "Рассмотрена"
    "REJECTED", "DECLINED" -> "Отклонено"
    "CLOSED" -> "Закрыта"
    "OPEN" -> "Открыта"
    "ASSIGNED" -> "Назначен консультант"
    "COMPLETED", "CONFIRMED" -> "Завершена"
    "ACTIVE" -> "В работе"
    "PENDING" -> "Ожидает ответа"
    "CANCELLED" -> "Отменена"
    "REQUESTED" -> "Заявка подана"
    "INVITED" -> "Приглашение получено"
    "LEFT" -> "Членство прекращено"
    "NONE" -> "Не состоит в палате"
    "PENDING_ACCEPTANCE" -> "Ожидает согласования"
    "DISPUTED" -> "Спор"
    "ACCEPTED" -> "Принято"
    "VERIFIED" -> "Подтверждено"
    "NOT_VERIFIED" -> "Не подтверждено"
    else -> value.takeIf { it.isNotBlank() } ?: "—"
}

private fun formatTimestamp(value: String): String {
    return try {
        java.time.OffsetDateTime.parse(value)
            .atZoneSameInstant(java.time.ZoneId.systemDefault())
            .format(java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy HH:mm"))
    } catch (_: Exception) { value }
}
private fun deadlineRemaining(value: String): String {
    return try {
        val deadline = java.time.Instant.parse(value)
        val seconds = java.time.Duration.between(java.time.Instant.now(), deadline).seconds
        if (seconds <= 0) "Срок истёк" else {
            val days = seconds / 86400
            val hours = (seconds % 86400) / 3600
            val minutes = (seconds % 3600) / 60
            if (days > 0) "До окончания: $days дн. $hours ч." else if (hours > 0) "До окончания: $hours ч. $minutes мин." else "До окончания: $minutes мин."
        }
    } catch (_: Exception) { "Срок окончания: $value" }
}


private object AvatarImageCache {
    private val images = mutableMapOf<String, android.graphics.Bitmap>()
    @Synchronized fun get(key: String): android.graphics.Bitmap? = images[key]
    @Synchronized fun put(key: String, bitmap: android.graphics.Bitmap) { images[key] = bitmap }
}
private fun compressAvatar(source: ByteArray): ByteArray {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(source, 0, source.size, bounds)
    var sample = 1
    while (bounds.outWidth / sample > 1200 || bounds.outHeight / sample > 1200) sample *= 2
    val decoded = BitmapFactory.decodeByteArray(source, 0, source.size, BitmapFactory.Options().apply { inSampleSize = sample })
        ?: throw IllegalArgumentException("Не удалось обработать фотографию.")
    val scale = minOf(1f, 720f / maxOf(decoded.width, decoded.height))
    val scaled = if (scale < 1f) android.graphics.Bitmap.createScaledBitmap(decoded,
        (decoded.width * scale).toInt().coerceAtLeast(1), (decoded.height * scale).toInt().coerceAtLeast(1), true) else decoded
    val output = java.io.ByteArrayOutputStream()
    scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, 78, output)
    if (scaled !== decoded) scaled.recycle()
    decoded.recycle()
    return output.toByteArray()
}
private fun loadAvatarBitmap(url: String, cacheKey: String = url, onLoaded: (android.graphics.Bitmap) -> Unit) {
    AvatarImageCache.get(cacheKey)?.let { onLoaded(it); return }
    Thread {
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10000; readTimeout = 15000; setRequestProperty("Accept", "image/*"); useCaches = true
            }
            val bytes = connection.inputStream.use { it.readBytes() }
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            while (bounds.outWidth / sample > 640 || bounds.outHeight / sample > 640) sample *= 2
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return@Thread
            AvatarImageCache.put(cacheKey, bitmap)
            onLoaded(bitmap)
        } catch (_: Exception) {
        } finally { connection?.disconnect() }
    }.start()
}

private fun JSONObject.money(field: String): String {
    val value = optString(field, "")
    return if (value.isBlank() || value == "null") "—" else "$value ₸"
}

@Composable
fun ZanQyzmetiApp(initialTab: String = "Главная") {
    var user by remember { mutableStateOf<JSONObject?>(null) }
    var tab by remember(initialTab) { mutableStateOf(initialTab) }
    var requests by remember { mutableStateOf(emptyList<JSONObject>()) }
    var chambers by remember { mutableStateOf(emptyList<JSONObject>()) }
    var complaints by remember { mutableStateOf(emptyList<JSONObject>()) }
    var complaintChat by remember { mutableStateOf<JSONObject?>(null) }
    var complaintMessages by remember { mutableStateOf(emptyList<JSONObject>()) }
    var gratitudes by remember { mutableStateOf(emptyList<JSONObject>()) }
    var memberships by remember { mutableStateOf(emptyList<JSONObject>()) }
    var verificationQueue by remember { mutableStateOf(emptyList<JSONObject>()) }
    var consultantDirectory by remember { mutableStateOf(emptyList<JSONObject>()) }
    var publicConsultants by remember { mutableStateOf(emptyList<JSONObject>()) }
    var deletedPublicProfiles by remember { mutableStateOf(emptyList<JSONObject>()) }
    var rankingCategory by remember { mutableStateOf("CIVIL") }
    var professionalRankings by remember { mutableStateOf(emptyList<JSONObject>()) }
    var rankingMethodology by remember { mutableStateOf<JSONObject?>(null) }
    var ratingAgreement by remember { mutableStateOf<JSONObject?>(null) }
    var offers by remember { mutableStateOf(emptyList<JSONObject>()) }
    var selectedRequest by remember { mutableStateOf<JSONObject?>(null) }
    var chatRequest by remember { mutableStateOf<JSONObject?>(null) }
    var chatMessages by remember { mutableStateOf(emptyList<JSONObject>()) }
    var directChats by remember { mutableStateOf(emptyList<JSONObject>()) }
    var directChat by remember { mutableStateOf<JSONObject?>(null) }
    var directChatMessages by remember { mutableStateOf(emptyList<JSONObject>()) }
    var unreadDirectMessageCount by remember { mutableIntStateOf(0) }
    var unreadServiceMessageCount by remember { mutableIntStateOf(0) }
    var unreadComplaintMessageCount by remember { mutableIntStateOf(0) }
    var unreadChamberMessageCount by remember { mutableIntStateOf(0) }
    var extensionRequest by remember { mutableStateOf<JSONObject?>(null) }
    var proposalRequest by remember { mutableStateOf<JSONObject?>(null) }
    var complaintRequest by remember { mutableStateOf<JSONObject?>(null) }
    var gratitudeRequest by remember { mutableStateOf<JSONObject?>(null) }
    var agreementRequest by remember { mutableStateOf<JSONObject?>(null) }
    var documentsOwner by remember { mutableStateOf("") }
    var documentsTitle by remember { mutableStateOf("Документы профиля") }
    var profileDocuments by remember { mutableStateOf(emptyList<JSONObject>()) }
    var createRequest by remember { mutableStateOf(false) }
    var directOrderConsultant by remember { mutableStateOf<JSONObject?>(null) }
    var knowledgeArticles by remember { mutableStateOf(emptyList<JSONObject>()) }
    var selectedArticle by remember { mutableStateOf<JSONObject?>(null) }
    var consultationBookings by remember { mutableStateOf(emptyList<JSONObject>()) }
    var availableSlots by remember { mutableStateOf(emptyList<JSONObject>()) }
    var selectedConsultantForSlots by remember { mutableStateOf("") }
    var assistantResult by remember { mutableStateOf<JSONObject?>(null) }
    var aiConversations by remember { mutableStateOf(emptyList<JSONObject>()) }
    var assistantConversationId by remember { mutableStateOf("") }
    var assistantMessages by remember { mutableStateOf(emptyList<JSONObject>()) }
    var timelineRequest by remember { mutableStateOf<JSONObject?>(null) }
    var timelineEvents by remember { mutableStateOf(emptyList<JSONObject>()) }
    var statusText by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var showAppearanceSettings by remember { mutableStateOf(false) }
    var wallpaperUri by remember { mutableStateOf<String?>(null) }
    var wallpaperPreset by remember { mutableStateOf("default") }
    var wallpaperBitmap by remember { mutableStateOf<ImageBitmap?>(null) }
    val context = LocalContext.current
    val appearancePreferences = remember(context) {
        context.getSharedPreferences("zanqyzmeti_appearance", Context.MODE_PRIVATE)
    }
    val appearanceUserId = user?.optString("id")?.takeIf { it.isNotBlank() && it != "null" }.orEmpty()

    LaunchedEffect(appearanceUserId) {
        if (appearanceUserId.isBlank()) {
            wallpaperUri = null
            wallpaperPreset = "default"
        } else {
            wallpaperUri = appearancePreferences.getString("wallpaper_uri_$appearanceUserId", null)
            wallpaperPreset = appearancePreferences.getString("wallpaper_preset_$appearanceUserId", "default") ?: "default"
        }
    }

    LaunchedEffect(wallpaperUri) {
        wallpaperBitmap = wallpaperUri?.let { decodeWallpaperImage(context, it) }
    }

    fun chooseBackgroundPreset(preset: String) {
        wallpaperUri = null
        wallpaperPreset = preset
        if (appearanceUserId.isNotBlank()) {
            appearancePreferences.edit()
                .remove("wallpaper_uri_$appearanceUserId")
                .putString("wallpaper_preset_$appearanceUserId", preset)
                .apply()
        }
    }

    val wallpaperPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null && appearanceUserId.isNotBlank()) {
            try {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (_: Exception) { }
            wallpaperUri = uri.toString()
            wallpaperPreset = "photo"
            appearancePreferences.edit()
                .putString("wallpaper_uri_$appearanceUserId", uri.toString())
                .putString("wallpaper_preset_$appearanceUserId", "photo")
                .apply()
        }
    }

    fun updateUnreadCounts(response: JSONObject) {
        unreadDirectMessageCount = response.optInt("direct_messages_count", 0).coerceAtLeast(0)
        unreadServiceMessageCount = response.optInt("service_messages_count", 0).coerceAtLeast(0)
        unreadComplaintMessageCount = response.optInt("complaint_messages_count", 0).coerceAtLeast(0)
        unreadChamberMessageCount = response.optInt("chamber_messages_count", 0).coerceAtLeast(0)
    }

    LaunchedEffect(user?.optString("id"), tab) {
        if (user != null && FirebaseApp.getApps(context).isNotEmpty()) {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { deviceToken ->
                ApiClient.registerPushToken(deviceToken)
            }
        }
    }

    LaunchedEffect(user?.optString("id")) {
        if (user == null) {
            unreadDirectMessageCount = 0
            unreadServiceMessageCount = 0
            unreadComplaintMessageCount = 0
            unreadChamberMessageCount = 0
        } else {
            while (true) {
                ApiClient.call("GET", "/api/messages/unread-count",
                    onSuccess = ::updateUnreadCounts,
                    onError = {}
                )
                if (tab == "Сообщения") {
                    ApiClient.call("GET", "/api/direct-chats", onSuccess = {
                        directChats = it.optJSONArray("conversations").objects()
                    }, onError = {})
                }
                delay(15000)
            }
        }
    }

    fun notifyError(message: String) {
        busy = false
        statusText = message
    }

    fun loadProfessionalRankings(category: String) {
        if (user == null) return
        busy = true
        ApiClient.call("GET", "/api/rankings/professionals?category=$category", onSuccess = {
            professionalRankings = it.optJSONArray("rankings").objects()
            rankingMethodology = it.optJSONObject("methodology")
            busy = false
        }, onError = ::notifyError)
    }

    LaunchedEffect(tab, rankingCategory, user?.optString("id")) {
        if (tab == "Рейтинг специалистов" && user != null) {
            loadProfessionalRankings(rankingCategory)
        }
    }

    fun loadProfileDocuments(ownerId: String, title: String) {
        if (ownerId.isBlank() || ownerId == "null") return
        ApiClient.call("GET", "/api/profiles/$ownerId/documents", onSuccess = {
            profileDocuments = it.optJSONArray("documents").objects()
            documentsOwner = ownerId
            documentsTitle = title
        }, onError = ::notifyError)
    }

    fun reload() {
        val current = user ?: return
        busy = true
        when {
            tab == "База знаний" ->
                ApiClient.call("GET", "/api/knowledge/articles", onSuccess = { knowledgeArticles = it.optJSONArray("articles").objects(); busy = false }, onError = ::notifyError)
            tab == "Помощник" ->
                ApiClient.call("GET", "/api/assistant/conversations", onSuccess = {
                    aiConversations = it.optJSONArray("conversations").objects()
                    busy = false
                }, onError = ::notifyError)
            tab == "Консультации" && current.optString("role") in listOf("CLIENT","CONSULTANT","ADVOCATE") ->
                ApiClient.call("GET", "/api/consultations/mine", onSuccess = { consultationBookings = it.optJSONArray("bookings").objects()
                    ApiClient.call("GET","/api/consultants",onSuccess={
                        publicConsultants=it.optJSONArray("consultants").objects()
                        deletedPublicProfiles=it.optJSONArray("deletedProfiles").objects()
                        busy=false
                    },onError=::notifyError)
                }, onError = ::notifyError)
            tab == "Сообщения" ->
                ApiClient.call("GET", "/api/direct-chats", onSuccess = {
                    directChats = it.optJSONArray("conversations").objects()
                    busy = false
                }, onError = ::notifyError)
            tab == "Консультанты" ->
                ApiClient.call("GET", "/api/consultants", onSuccess = {
                    publicConsultants = it.optJSONArray("consultants").objects()
                    deletedPublicProfiles = it.optJSONArray("deletedProfiles").objects()
                    busy = false
                }, onError = ::notifyError)
            tab == "Заявки" && current.optString("role") in listOf("CLIENT", "CONSULTANT", "ADVOCATE") ->
                ApiClient.call("GET", "/api/requests", onSuccess = {
                    requests = it.optJSONArray("requests").objects()
                    statusText = it.optString("notice", "")
                    busy = false
                }, onError = ::notifyError)
            tab == "Палаты" && current.optString("role") == "CHAMBER" ->
                ApiClient.call("GET", "/api/chamber/memberships", onSuccess = { membershipResponse ->
                    memberships = membershipResponse.optJSONArray("memberships").objects()
                    ApiClient.call("GET", "/api/chamber/consultants/verification", onSuccess = { reviewResponse ->
                        verificationQueue = reviewResponse.optJSONArray("consultants").objects()
                    }, onError = ::notifyError)
                    ApiClient.call("GET", "/api/chamber/complaints", onSuccess = {
                        complaints = it.optJSONArray("complaints").objects()
                        ApiClient.call("GET", "/api/chamber/gratitudes", onSuccess = {
                            gratitudes = it.optJSONArray("gratitudes").objects(); busy = false
                        }, onError = ::notifyError)
                    }, onError = ::notifyError)
                }, onError = ::notifyError)
            tab == "Палаты" && current.optString("role") in listOf("CONSULTANT", "ADVOCATE") ->
                ApiClient.call("GET", "/api/chambers", onSuccess = {
                    chambers = it.optJSONArray("chambers").objects()
                    ApiClient.call("GET", "/api/consultants/me/chamber-membership", onSuccess = { memberResponse ->
                        memberships = memberResponse.optJSONArray("memberships").objects()
                        ApiClient.call("GET", "/api/consultant/complaints", onSuccess = { complaintResponse ->
                            complaints = complaintResponse.optJSONArray("complaints").objects(); busy = false
                        }, onError = ::notifyError)
                    }, onError = ::notifyError)
                }, onError = ::notifyError)
            tab == "Палаты" ->
                ApiClient.call("GET", "/api/chambers", onSuccess = {
                    chambers = it.optJSONArray("chambers").objects(); busy = false
                }, onError = ::notifyError)
            tab == "Жалобы" && current.optString("role") == "CLIENT" ->
                ApiClient.call("GET", "/api/complaints/mine", onSuccess = { complaints = it.optJSONArray("complaints").objects(); busy = false }, onError = ::notifyError)
            tab == "Жалобы" && current.optString("role") in listOf("CONSULTANT", "ADVOCATE") ->
                ApiClient.call("GET", "/api/consultant/complaints", onSuccess = { complaints = it.optJSONArray("complaints").objects(); busy = false }, onError = ::notifyError)
            tab == "Жалобы" && current.optString("role") == "CHAMBER" ->
                ApiClient.call("GET", "/api/chamber/complaints", onSuccess = { complaints = it.optJSONArray("complaints").objects(); busy = false }, onError = ::notifyError)
            tab == "Главная" && current.optString("role") == "CHAMBER" ->
                ApiClient.call("GET", "/api/chamber/complaints", onSuccess = {
                    complaints = it.optJSONArray("complaints").objects(); busy = false
                }, onError = ::notifyError)
            tab == "Главная" && current.optString("role") in listOf("CLIENT", "CONSULTANT", "ADVOCATE") ->
                ApiClient.call("GET", "/api/requests", onSuccess = {
                    requests = it.optJSONArray("requests").objects()
                    statusText = it.optString("notice", "")
                    busy = false
                }, onError = ::notifyError)
            tab == "Профиль" ->
                ApiClient.call("GET", "/api/auth/me", onSuccess = {
                    user = it.optJSONObject("user")
                    busy = false
                }, onError = ::notifyError)
            else -> busy = false
        }
    }

    fun startDirectChat(consultant: JSONObject) {
        val consultantId = consultant.optString("id")
        if (consultantId.isBlank() || consultantId == user?.optString("id")) return
        busy = true
        ApiClient.call("POST", "/api/direct-chats", JSONObject().put("consultantId", consultantId),
            onSuccess = { response ->
                val opened = response.optJSONObject("conversation") ?: JSONObject()
                opened.put("other_name", consultant.optString("full_name"))
                opened.put("other_role", consultant.optString("professional_role"))
                opened.put("chamber_name", consultant.optString("chamber_name"))
                directChat = opened
                directChatMessages = emptyList()
                tab = "Сообщения"
                ApiClient.call("GET", "/api/direct-chats/" + opened.optString("id") + "/messages",
                    onSuccess = {
                        directChatMessages = it.optJSONArray("messages").objects()
                        busy = false
                        ApiClient.call("GET", "/api/messages/unread-count",
                            onSuccess = ::updateUnreadCounts,
                            onError = {}
                        )
                    },
                    onError = ::notifyError
                )
            },
            onError = ::notifyError
        )
    }

    fun loadProposals(request: JSONObject) {
        val id = request.optString("id")
        if (id.isBlank()) return
        ApiClient.call("GET", "/api/requests/$id/proposals", onSuccess = {
            offers = it.optJSONArray("proposals").objects()
            selectedRequest = request
        }, onError = ::notifyError)
    }

    fun acceptComplaint(item: JSONObject) {
        val id = item.optString("id")
        ApiClient.call("PATCH", "/api/chamber/complaints/$id", JSONObject().put("status", "UNDER_REVIEW"),
            onSuccess = {
                statusText = "Жалоба принята в рассмотрение."
                val opened = JSONObject(item.toString()).put("status", "UNDER_REVIEW")
                complaintChat = opened
                ApiClient.call("GET", "/api/complaints/$id/messages",
                    onSuccess = { complaintMessages = it.optJSONArray("messages").objects() },
                    onError = ::notifyError)
                reload()
            }, onError = ::notifyError)
    }

    MaterialTheme(
        colorScheme = lightColorScheme(primary = Navy, secondary = Blue, background = Pale, surface = Color.White)
    ) {
        if (user == null) {
            AuthScreen(
                busy = busy,
                status = statusText,
                onAuth = { isRegister, fullName, phone, password, role, chamberName, chamberRegion, chamberEmail, advocateLicenseNumber, advocateLicenseIssuedAt ->
                    busy = true
                    statusText = ""
                    val body = JSONObject().put("phone", phone).put("password", password)
                    if (isRegister) {
                        body.put("fullName", fullName).put("role", role)
                        if (role == "CHAMBER") {
                            body.put("chamberName", chamberName).put("chamberRegion", chamberRegion).put("chamberPhone", phone)
                            if (chamberEmail.isNotBlank()) body.put("chamberEmail", chamberEmail)
                        }
                        if (role == "ADVOCATE") {
                            body.put("advocateLicenseNumber", advocateLicenseNumber)
                            if (advocateLicenseIssuedAt.isNotBlank()) body.put("advocateLicenseIssuedAt", advocateLicenseIssuedAt)
                        }
                    }
                    ApiClient.call(
                        "POST",
                        if (isRegister) "/api/auth/register" else "/api/auth/login",
                        body,
                        onSuccess = { response ->
                            ApiClient.token = response.optString("token")
                            ApiClient.call("GET", "/api/auth/me", onSuccess = { me ->
                                val signedInUser = me.optJSONObject("user")
                                if (signedInUser?.optString("role") == "ADMIN") {
                                    ApiClient.token = null
                                    statusText = "Администратор не использует мобильное приложение. Служебные функции доступны отдельно."
                                } else {
                                    user = signedInUser
                                    tab = "Главная"
                                    statusText = response.optString("message", "Вы вошли в приложение.")
                                }
                                busy = false
                            }, onError = ::notifyError)
                        },
                        onError = ::notifyError
                    )
                }
            )
        } else {
            LaunchedEffect(tab, user?.optString("role")) { reload() }
            Scaffold(
                containerColor = Color.Transparent,
                topBar = {
                    Column(Modifier.fillMaxWidth().background(Color.White)) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(Modifier.size(42.dp).background(Navy, RoundedCornerShape(14.dp)), contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Gavel, contentDescription = "Закон", tint = Color.White, modifier = Modifier.size(24.dp))
                            }
                            Spacer(Modifier.width(11.dp))
                            Column(Modifier.weight(1f)) {
                                Text("Заң Қызметі", color = Navy, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                                Text("Платформа юридической помощи", color = Color(0xFF718096), fontSize = 10.sp)
                            }
                            IconButton(onClick = { tab = "Сообщения"; statusText = "" }) {
                                Box(Modifier.size(38.dp), contentAlignment = Alignment.Center) {
                                    Icon(Icons.Default.ChatBubbleOutline, contentDescription = "Сообщения", tint = Blue, modifier = Modifier.size(23.dp))
                                    if (unreadDirectMessageCount > 0) {
                                        Box(
                                            Modifier.align(Alignment.TopEnd).size(17.dp)
                                                .background(Red, RoundedCornerShape(50)),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(unreadDirectMessageCount.coerceAtMost(99).toString(), color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            }
                            Surface(color = SoftBlue, shape = RoundedCornerShape(50)) {
                                Text(roleLabel(user!!.optString("role")), color = Navy, fontSize = 10.sp, fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp))
                            }
                            IconButton(
                                onClick = { showAppearanceSettings = true },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    Icons.Default.Settings,
                                    contentDescription = "Настройки оформления",
                                    tint = Blue,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                        }
                        Box(Modifier.fillMaxWidth().height(3.dp).background(Red))
                    }
                },
                bottomBar = {
                    val chamberRole = user!!.optString("role") == "CHAMBER"
                    val navItems = if (chamberRole) listOf("Главная", "Жалобы", "Палаты", "Ещё", "Профиль")
                        else listOf("Главная", "Заявки", "Консультанты", "Ещё", "Профиль")
                    NavigationBar(containerColor = Color.White, tonalElevation = 10.dp) {
                        navItems.forEach { item ->
                            NavigationBarItem(
                                selected = tab == item || (tab in listOf("Жалобы", "Палаты", "Консультации", "Помощник", "База знаний", "Сообщения", "Рейтинг специалистов", "О приложении", "Поддержка") && item == "Ещё"),
                                onClick = { tab = item; statusText = "" },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = Blue,
                                    selectedTextColor = Navy,
                                    indicatorColor = SoftBlue,
                                    unselectedIconColor = Color(0xFF8995A8),
                                    unselectedTextColor = Color(0xFF8995A8)
                                ),
                                icon = {
                                    Box(Modifier.size(30.dp), contentAlignment = Alignment.Center) {
                                        Icon(when (item) {
                                            "Заявки", "Жалобы" -> Icons.Default.Assignment
                                            "Консультанты", "Профиль" -> Icons.Default.Person
                                            "Палаты" -> Icons.Default.AccountBalance
                                            "Ещё" -> Icons.Default.Gavel
                                            else -> Icons.Default.Home
                                        }, contentDescription = item)
                                        val unreadForDestination = when (item) {
                                            "Заявки" -> unreadServiceMessageCount
                                            "Жалобы" -> unreadComplaintMessageCount
                                            "Палаты" -> unreadChamberMessageCount
                                            else -> 0
                                        }
                                        if (unreadForDestination > 0) {
                                            Box(
                                                Modifier.align(Alignment.TopEnd).size(16.dp)
                                                    .background(Red, RoundedCornerShape(50)),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                Text(unreadForDestination.coerceAtMost(99).toString(), color = Color.White, fontSize = 8.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }
                                },
                                label = { Text(item, maxLines = 1, fontSize = 10.sp, fontWeight = if (tab == item) FontWeight.Bold else FontWeight.Normal) }
                            )
                        }
                    }
                }
            ) { padding ->
                Column(
                    Modifier.padding(padding).fillMaxSize()
                        .userWindowBackground(wallpaperBitmap, windowBackgroundColor(wallpaperPreset))
                ) {
                    if (statusText.isNotBlank()) {
                        Text(
                            statusText,
                            color = if (listOf("не удалось", "ошиб", "неверн", "недоступ", "запрещ", "не найден", "превыш", "не прош").any { statusText.contains(it, true) }) Red else Color(0xFF16804A),
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                            fontSize = 12.sp
                        )
                    }
                    when (tab) {
                        "База знаний" -> KnowledgeScreen(
                            articles = knowledgeArticles,
                            selectedArticle = selectedArticle,
                            onRefresh = ::reload,
                            onOpen = { article ->
                                ApiClient.call("GET","/api/knowledge/articles/${article.optString("slug")}",onSuccess={selectedArticle=it.optJSONObject("article")},onError=::notifyError)
                            },
                            onCloseArticle = { selectedArticle = null }
                        )
                        "Помощник" -> AssistantScreen(
                            conversations = aiConversations,
                            conversationId = assistantConversationId,
                            messages = assistantMessages,
                            busy = busy,
                            onOpenConversation = { id ->
                                busy = true
                                ApiClient.call("GET", "/api/assistant/conversations/$id", onSuccess = {
                                    assistantConversationId = id
                                    assistantMessages = it.optJSONArray("messages").objects()
                                    busy = false
                                }, onError = ::notifyError)
                            },
                            onNewConversation = {
                                assistantConversationId = ""
                                assistantMessages = emptyList()
                                statusText = ""
                            },
                            onDeleteConversation = { id ->
                                ApiClient.call("DELETE", "/api/assistant/conversations/$id", JSONObject(),
                                    onSuccess = {
                                        aiConversations = aiConversations.filterNot { it.optString("id") == id }
                                        if (assistantConversationId == id) {
                                            assistantConversationId = ""
                                            assistantMessages = emptyList()
                                        }
                                        statusText = it.optString("message")
                                    }, onError = ::notifyError
                                )
                            },
                            onAsk = { question ->
                                busy = true
                                val body = JSONObject()
                                    .put("message", question)
                                    .put("conversationId", if (assistantConversationId.isBlank()) JSONObject.NULL else assistantConversationId)
                                ApiClient.call("POST", "/api/assistant/chat", body,
                                    onSuccess = { response ->
                                        assistantConversationId = response.optString("conversationId")
                                        response.optJSONObject("userMessage")?.let { assistantMessages = assistantMessages + it }
                                        response.optJSONObject("assistantMessage")?.let { assistantMessages = assistantMessages + it }
                                        statusText = response.optString("disclaimer")
                                        ApiClient.call("GET", "/api/assistant/conversations", onSuccess = {
                                            aiConversations = it.optJSONArray("conversations").objects()
                                            busy = false
                                        }, onError = ::notifyError)
                                    },
                                    onError = ::notifyError
                                )
                            }
                        )
                        "Консультации" -> ConsultationsScreen(
                            user = user!!,
                            bookings = consultationBookings,
                            consultants = publicConsultants,
                            slots = availableSlots,
                            selectedConsultantId = selectedConsultantForSlots,
                            onRefresh = ::reload,
                            onLoadSlots = { consultantId ->
                                selectedConsultantForSlots = consultantId
                                ApiClient.call("GET","/api/consultants/$consultantId/availability",onSuccess={availableSlots=it.optJSONArray("slots").objects()},onError=::notifyError)
                            },
                            onBook = { slotId,topic ->
                                ApiClient.call("POST","/api/consultations/book",JSONObject().put("slotId",slotId).put("topic",topic),
                                    onSuccess={statusText=it.optString("message");availableSlots=emptyList();reload()},onError=::notifyError)
                            },
                            onAddSlot = { start,end,format,location ->
                                ApiClient.call("POST","/api/consultants/me/availability",JSONObject().put("startsAt",start).put("endsAt",end).put("serviceFormat",format).put("location",location),
                                    onSuccess={statusText=it.optString("message");reload()},onError=::notifyError)
                            },
                            onRespond = { id,decision ->
                                ApiClient.call("PATCH","/api/consultations/$id/respond",JSONObject().put("decision",decision),
                                    onSuccess={statusText=it.optString("message");reload()},onError=::notifyError)
                            },
                            busy = busy
                        )
                        "Консультанты" -> ConsultantDirectoryScreen(
                            consultants = publicConsultants,
                            deletedProfiles = deletedPublicProfiles,
                            currentUserId = user!!.optString("id"),
                            currentUserRole = user!!.optString("role"),
                            onRefresh = ::reload,
                            onMessage = ::startDirectChat,
                            onOrder = { professional -> directOrderConsultant = professional }
                        )
                        "Рейтинг специалистов" -> ProfessionalRankingScreen(
                            rankings = professionalRankings,
                            selectedCategory = rankingCategory,
                            methodology = rankingMethodology,
                            busy = busy,
                            onRefresh = { loadProfessionalRankings(rankingCategory) },
                            onSelectCategory = { rankingCategory = it }
                        )
                        "Сообщения" -> MessagesScreen(
                            conversations = directChats,
                            onRefresh = ::reload,
                            onOpen = { conversation ->
                                directChat = conversation
                                directChatMessages = emptyList()
                                ApiClient.call("GET", "/api/direct-chats/" + conversation.optString("id") + "/messages",
                                    onSuccess = {
                                        directChatMessages = it.optJSONArray("messages").objects()
                                        directChats = directChats.map { currentConversation ->
                                            if (currentConversation.optString("id") == conversation.optString("id")) {
                                                JSONObject(currentConversation.toString()).put("unread_count", 0)
                                            } else currentConversation
                                        }
                                        ApiClient.call("GET", "/api/messages/unread-count",
                                            onSuccess = ::updateUnreadCounts,
                                            onError = {}
                                        )
                                    },
                                    onError = ::notifyError
                                )
                            }
                        )
                        "О приложении", "Поддержка" -> InfoScreen(
                            title = tab,
                            role = user!!.optString("role"),
                            onComplaints = { tab = "Жалобы"; statusText = "" },
                            onChambers = { tab = "Палаты"; statusText = "" },
                            onProfile = { tab = "Профиль"; statusText = "" }
                        )
                        "Ещё" -> MoreScreen(
                            role = user!!.optString("role"),
                            unreadDirectCount = unreadDirectMessageCount,
                            unreadServiceCount = unreadServiceMessageCount,
                            unreadComplaintCount = unreadComplaintMessageCount,
                            unreadChamberCount = unreadChamberMessageCount,
                            onNavigate = { destination -> tab = destination; statusText = "" }
                        )
                        "Жалобы" -> ComplaintsScreen(
                            role = user!!.optString("role"), complaints = complaints,
                            onRefresh = ::reload,
                            onAccept = ::acceptComplaint,
                            onOpenChat = { item ->
                                complaintChat = item
                                ApiClient.call("GET", "/api/complaints/${item.optString("id")}/messages", onSuccess = { complaintMessages = it.optJSONArray("messages").objects() }, onError = ::notifyError)
                            }
                        )
                        "Заявки" -> RequestsScreen(
                            user = user!!,
                            requests = requests,
                            onRefresh = {
                                val pendingPayments = requests.filter { it.optString("payment_status") == "PENDING" && it.optString("agreement_id").isNotBlank() }
                                if (pendingPayments.isEmpty()) reload() else {
                                    var completedChecks = 0
                                    pendingPayments.forEach { paymentRequest ->
                                        ApiClient.call(
                                            "GET", "/api/payments/requests/${paymentRequest.optString("id")}",
                                            onSuccess = {
                                                completedChecks += 1
                                                if (completedChecks == pendingPayments.size) reload()
                                            },
                                            onError = { error ->
                                                statusText = error
                                                completedChecks += 1
                                                if (completedChecks == pendingPayments.size) reload()
                                            }
                                        )
                                    }
                                }
                            },
                            onCreate = { createRequest = true },
                            onPropose = { proposalRequest = it },
                            onOffers = ::loadProposals,
                            onComplaint = { complaintRequest = it },
                            onGratitude = { gratitudeRequest = it },
                            onReview = { ratingAgreement = it },
                            onCreateAgreement = { agreementRequest = it },
                            onAcceptAgreement = { request -> ApiClient.call("PATCH", "/api/agreements/${request.optString("agreement_id")}/accept", JSONObject(), onSuccess = { statusText = it.optString("message"); reload() }, onError = ::notifyError) },
                            onDelete = { request ->
                                ApiClient.call("DELETE", "/api/requests/${request.optString("id")}", onSuccess = {
                                    statusText = it.optString("message", "Заявка удалена.")
                                    reload()
                                }, onError = ::notifyError)
                            },
                            onCancel = { request, reason ->
                                ApiClient.call("PATCH", "/api/requests/${request.optString("id")}/cancel",
                                    JSONObject().put("reason", reason), onSuccess = {
                                        statusText = it.optString("message", "Заявка закрыта.")
                                        reload()
                                    }, onError = ::notifyError)
                            },
                            onDownloadAgreement = { request ->
                                val suffix = request.optString("agreement_id").take(8)
                                ApiClient.download(context,
                                    "/api/agreements/${request.optString("agreement_id")}/document",
                                    "Dogovor-$suffix.doc",
                                    onQueued = { statusText = "Загрузка договора началась. Файл появится в папке «Загрузки»." },
                                    onError = ::notifyError)
                            },
                            onDownloadAct = { request ->
                                val suffix = request.optString("agreement_id").take(8)
                                ApiClient.download(context,
                                    "/api/agreements/${request.optString("agreement_id")}/act",
                                    "Akt-uslug-$suffix.doc",
                                    onQueued = { statusText = "Загрузка акта началась. Файл появится в папке «Загрузки»." },
                                    onError = ::notifyError)
                            },
                            onPay = { request ->
                                ApiClient.call("POST", "/api/payments/requests/${request.optString("id")}/checkout", JSONObject(),
                                    onSuccess = { response ->
                                        val checkoutUrl = response.optString("checkoutUrl")
                                        if (checkoutUrl.startsWith("https://customer.freedompay.kz/")) {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(checkoutUrl)))
                                        } else statusText = "Провайдер не вернул безопасную страницу оплаты."
                                    },
                                    onError = ::notifyError
                                )
                            },
                            onViewDocuments = { request ->
                                val ownerId = if (user!!.optString("role") == "CLIENT") request.optString("assigned_consultant_id") else request.optString("client_id")
                                val ownerTitle = if (user!!.optString("role") == "CLIENT") "Документы консультанта" else "Документы клиента"
                                loadProfileDocuments(ownerId, ownerTitle)
                            },
                            onChat = { request ->
                                chatRequest = request
                                ApiClient.call("GET", "/api/requests/${request.optString("id")}/messages", onSuccess = {
                                    chatMessages = it.optJSONArray("messages").objects()
                                    requests = requests.map { current -> if (current.optString("id") == request.optString("id")) JSONObject(current.toString()).put("unread_messages_count", 0) else current }
                                }, onError = ::notifyError)
                            },
                            onExtend = { extensionRequest = it },
                            onRespondExtension = { id, decision -> ApiClient.call("PATCH", "/api/agreement-extensions/$id/respond", JSONObject().put("decision", decision), onSuccess = { statusText = it.optString("message"); reload() }, onError = ::notifyError) },
                            onTimeline = { request ->
                                timelineRequest = request
                                ApiClient.call("GET","/api/requests/${request.optString("id")}/timeline",onSuccess={timelineEvents=it.optJSONArray("events").objects()},onError=::notifyError)
                            },
                            onComplete = { request -> ApiClient.call("POST", "/api/agreements/${request.optString("agreement_id")}/completion", JSONObject().put("completionNote", "Юрист отметил выполнение заказа. Просьба проверить результат и подтвердить завершение."), onSuccess = { statusText = it.optString("message"); reload() }, onError = ::notifyError) },
                            onConfirmCompletion = { request -> ApiClient.call("PATCH", "/api/completions/${request.optString("completion_id")}/confirm", JSONObject(), onSuccess = { statusText = it.optString("message"); reload() }, onError = ::notifyError) },
                            busy = busy
                        )
                        "Палаты" -> ChambersScreen(
                            user = user!!,
                            chambers = chambers,
                            complaints = complaints,
                            gratitudes = gratitudes,
                            memberships = memberships,
                            verificationQueue = verificationQueue,
                            consultantDirectory = consultantDirectory,
                            onRefresh = ::reload,
                            onSearchConsultants = { query ->
                                if (query.trim().length >= 2) ApiClient.call("GET", "/api/chamber/consultants?q=" + java.net.URLEncoder.encode(query.trim(), "UTF-8"), onSuccess = {
                                    consultantDirectory = it.optJSONArray("consultants").objects()
                                }, onError = ::notifyError)
                            },
                            onInvite = { consultantId ->
                                ApiClient.call("POST", "/api/chamber/memberships/invite", JSONObject().put("consultantId", consultantId),
                                    onSuccess = { statusText = it.optString("message"); consultantDirectory = emptyList(); reload() },
                                    onError = ::notifyError)
                            },
                            onMembershipDecision = { id, decision ->
                                ApiClient.call("PATCH", "/api/chamber/memberships/$id", JSONObject().put("decision", decision),
                                    onSuccess = { statusText = it.optString("message"); reload() },
                                    onError = ::notifyError)
                            },
                            onVerificationDecision = { consultantId, decision, note ->
                                ApiClient.call("PATCH", "/api/chamber/consultants/$consultantId/verification",
                                    JSONObject().put("status", decision).put("note", note),
                                    onSuccess = { statusText = it.optString("message"); reload() },
                                    onError = ::notifyError)
                            },
                            onApplyMembership = { chamberId ->
                                ApiClient.call("POST", "/api/consultants/me/chamber-request", JSONObject().put("chamberId", chamberId),
                                    onSuccess = { statusText = it.optString("message"); reload() },
                                    onError = ::notifyError)
                            },
                            onLeaveMembership = { _ ->
                                ApiClient.call("POST", "/api/consultants/me/chamber-membership/leave", JSONObject(),
                                    onSuccess = { response ->
                                        statusText = response.optString("message")
                                        ApiClient.call("GET", "/api/auth/me", onSuccess = { me -> user = me.optJSONObject("user"); reload() }, onError = ::notifyError)
                                    },
                                    onError = ::notifyError)
                            },
                            onAcceptInvitation = { id, accept ->
                                ApiClient.call("PATCH", "/api/consultants/me/chamber-invitations/$id", JSONObject().put("accept", accept),
                                    onSuccess = { statusText = it.optString("message"); reload() },
                                    onError = ::notifyError)
                            },
                            onViewConsultantDocuments = { id, title -> loadProfileDocuments(id, title) },
                            onUpdateComplaint = { id ->
                                complaints.firstOrNull { it.optString("id") == id }?.let(::acceptComplaint)
                            }
                        )
                        "Профиль" -> ProfileScreen(
                            user = user!!,
                            onSaveConsultant = { body ->
                                busy = true
                                ApiClient.call("PUT", "/api/consultants/me", body,
                                    onSuccess = { response ->
                                        response.optJSONObject("profile")?.let { profile ->
                                            user!!.put("office_address", profile.optString("office_address"))
                                            user!!.put("service_id_number", profile.optString("service_id_number"))
                                            user!!.put("public_status", profile.optString("public_status"))
                                        }
                                        statusText = response.optString("message"); busy = false
                                    },
                                    onError = ::notifyError)
                            },
                            onUploadMembershipCertificate = { body ->
                                ApiClient.call("POST", "/api/consultants/me/membership-certificate", body,
                                    onSuccess = { response ->
                                        response.optJSONObject("document")?.let { doc ->
                                            user!!.put("membership_certificate_document_id", doc.optString("id"))
                                        }
                                        user!!.put("membership_accepted_at", response.optString("membershipAcceptedAt"))
                                        ApiClient.call("GET", "/api/my/documents", onSuccess = { }, onError = {})
                                        statusText = response.optString("message")
                                    }, onError = ::notifyError)
                            },
                            onLogout = {
                                val finishLogout = {
                                    ApiClient.token = null
                                    user = null
                                    requests = emptyList()
                                    statusText = ""
                                }
                                if (ApiClient.token != null && FirebaseApp.getApps(context).isNotEmpty()) {
                                    FirebaseMessaging.getInstance().token.addOnSuccessListener { deviceToken ->
                                        ApiClient.call(
                                            "DELETE", "/api/push-tokens", JSONObject().put("token", deviceToken),
                                            onSuccess = { finishLogout() },
                                            onError = { finishLogout() }
                                        )
                                    }.addOnFailureListener { finishLogout() }
                                } else finishLogout()
                            },
                            onDeleteDocument = { id -> ApiClient.call("DELETE", "/api/profile-documents/$id", JSONObject(), onSuccess = { statusText = it.optString("message"); reload() }, onError = ::notifyError) },
                            onDeleteAvatar = { ApiClient.call("DELETE", "/api/profile/avatar", JSONObject(), onSuccess = { statusText = it.optString("message"); reload() }, onError = ::notifyError) },
                            onDeleteAccount = { password ->
                                busy = true
                                ApiClient.call(
                                    "DELETE",
                                    "/api/account",
                                    JSONObject().put("password", password),
                                    onSuccess = { response ->
                                        busy = false
                                        val cleanupNote = if (response.optBoolean("storageCleanupPending"))
                                            " Некоторые файлы в хранилище требуют дополнительной очистки."
                                        else ""
                                        statusText = response.optString("message") + cleanupNote
                                        ApiClient.token = null
                                        user = null
                                    },
                                    onError = ::notifyError
                                )
                            },
                            busy = busy
                        )
                        "Главная" -> HomeScreen(
                            user = user!!,
                            requests = requests,
                            complaints = complaints,
                            onRequests = { tab = if (user!!.optString("role") == "CHAMBER") "Жалобы" else "Заявки" },
                            onChambers = { tab = "Палаты" },
                            onProfile = { tab = "Профиль" },
                            onCreate = { createRequest = true },
                            onAssistant = { tab = "Помощник" },
                            onKnowledge = { tab = "База знаний" },
                            onConsultations = { tab = "Консультации" },
                            onRefresh = ::reload
                        )
                        else -> InfoScreen(
                            title = "Поддержка",
                            role = user!!.optString("role"),
                            onComplaints = { tab = "Жалобы" },
                            onChambers = { tab = "Палаты" },
                            onProfile = { tab = "Профиль" }
                        )
                    }
                }
            }

            timelineRequest?.let { item ->
                CaseTimelineDialog(
                    request=item, events=timelineEvents,
                    onRefresh={ApiClient.call("GET","/api/requests/${item.optString("id")}/timeline",onSuccess={timelineEvents=it.optJSONArray("events").objects()},onError=::notifyError)},
                    onAdd={title,details -> ApiClient.call("POST","/api/requests/${item.optString("id")}/timeline",JSONObject().put("title",title).put("details",details),
                        onSuccess={it.optJSONObject("event")?.let { event -> timelineEvents=timelineEvents+event };statusText="Событие добавлено."},onError=::notifyError)},
                    onDismiss={timelineRequest=null}
                )
            }
            if (createRequest) {
                CreateRequestDialog(
                    onDismiss = { createRequest = false },
                    onSubmit = { body ->
                        busy = true
                        ApiClient.call("POST", "/api/requests", body,
                            onSuccess = { createRequest = false; statusText = "Заявка опубликована."; reload() },
                            onError = ::notifyError)
                    }
                )
            }
            directOrderConsultant?.let { professional ->
                DirectOrderDialog(
                    consultant = professional,
                    onDismiss = { directOrderConsultant = null },
                    onSubmit = { body ->
                        busy = true
                        ApiClient.call(
                            "POST",
                            "/api/consultants/${professional.optString("id")}/orders",
                            body,
                            onSuccess = { response ->
                                directOrderConsultant = null
                                busy = false
                                statusText = response.optString(
                                    "message",
                                    "Заказ направлен выбранному специалисту."
                                )
                                tab = "Заявки"
                            },
                            onError = ::notifyError
                        )
                    }
                )
            }
            proposalRequest?.let { request ->
                ProposalDialog(
                    request = request,
                    onDismiss = { proposalRequest = null },
                    onSubmit = { body ->
                        ApiClient.call("POST", "/api/requests/${request.optString("id")}/proposals", body,
                            onSuccess = { proposalRequest = null; statusText = "Отклик отправлен."; reload() },
                            onError = ::notifyError)
                    }
                )
            }
            if (documentsOwner.isNotBlank()) {
                ProfileDocumentsDialog(
                    title = documentsTitle,
                    documents = profileDocuments,
                    onOpen = { documentId ->
                        ApiClient.call("GET", "/api/profile-documents/$documentId/url", onSuccess = { response ->
                            val url = response.optString("url")
                            if (url.startsWith("https://")) context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                        }, onError = ::notifyError)
                    },
                    onDismiss = { documentsOwner = "" }
                )
            }
            agreementRequest?.let { request ->
                AgreementDialog(
                    request = request,
                    onDismiss = { agreementRequest = null },
                    onSubmit = { body ->
                        ApiClient.call("POST", "/api/requests/${request.optString("id")}/agreement", body,
                            onSuccess = { agreementRequest = null; statusText = it.optString("message"); reload() },
                            onError = ::notifyError)
                    }
                )
            }
            ratingAgreement?.let { request ->
                ServiceReviewDialog(request, onDismiss = { ratingAgreement = null }, onSubmit = { rating, comment, quality, deadline, communication, result ->
                    ApiClient.call("POST", "/api/agreements/${request.optString("agreement_id")}/review",
                        JSONObject().put("rating", rating).put("comment", comment).put("qualityScore",quality).put("deadlineScore",deadline).put("communicationScore",communication).put("resultScore",result),
                        onSuccess = { ratingAgreement = null; statusText = it.optString("message", "Оценка сохранена."); reload() }, onError = ::notifyError)
                })
            }
            gratitudeRequest?.let { request ->
                GratitudeDialog(
                    request = request,
                    onDismiss = { gratitudeRequest = null },
                    onSubmit = { message ->
                        ApiClient.call("POST", "/api/requests/${request.optString("id")}/gratitude", JSONObject().put("message", message),
                            onSuccess = { gratitudeRequest = null; statusText = it.optString("message"); reload() },
                            onError = ::notifyError)
                    }
                )
            }
            complaintRequest?.let { request ->
                ComplaintDialog(
                    request = request,
                    onDismiss = { complaintRequest = null },
                    onSubmit = { body ->
                        ApiClient.call("POST", "/api/complaints", body,
                            onSuccess = { complaintRequest = null; statusText = it.optString("message"); reload() },
                            onError = ::notifyError)
                    }
                )
            }
            complaintChat?.let { item ->
                ComplaintChatDialog(
                    complaint = item, user = user!!, messages = complaintMessages,
                    onRefresh = { ApiClient.call("GET", "/api/complaints/${item.optString("id")}/messages", onSuccess = { complaintMessages = it.optJSONArray("messages").objects() }, onError = ::notifyError) },
                    onSend = { message -> ApiClient.call("POST", "/api/complaints/${item.optString("id")}/messages", JSONObject().put("body", message), onSuccess = { response -> response.optJSONObject("message")?.let { complaintMessages = complaintMessages + it } }, onError = ::notifyError) },
                    onDismiss = { complaintChat = null }
                )
            }
            directChat?.let { conversation ->
                DirectChatDialog(
                    conversation = conversation,
                    user = user!!,
                    messages = directChatMessages,
                    onRefresh = {
                        ApiClient.call("GET", "/api/direct-chats/" + conversation.optString("id") + "/messages",
                            onSuccess = { directChatMessages = it.optJSONArray("messages").objects() },
                            onError = ::notifyError
                        )
                    },
                    onSend = { message ->
                        ApiClient.call("POST", "/api/direct-chats/" + conversation.optString("id") + "/messages",
                            JSONObject().put("body", message),
                            onSuccess = { response ->
                                response.optJSONObject("message")?.let { directChatMessages = directChatMessages + it }
                                ApiClient.call("GET", "/api/messages/unread-count",
                                    onSuccess = ::updateUnreadCounts,
                                    onError = {}
                                )
                            },
                            onError = ::notifyError
                        )
                    },
                    onAttach = { name, mime, base64 ->
                        ApiClient.call(
                            "POST", "/api/direct-chats/${conversation.optString("id")}/messages/attachment",
                            JSONObject().put("name", name).put("mimeType", mime).put("base64", base64),
                            onSuccess = { response ->
                                response.optJSONObject("message")?.let { directChatMessages = directChatMessages + it }
                                ApiClient.call("GET", "/api/messages/unread-count",
                                    onSuccess = ::updateUnreadCounts, onError = {})
                            },
                            onError = ::notifyError
                        )
                    },
                    onDeleteAttachment = { id ->
                        ApiClient.call("DELETE", "/api/direct-chat-attachments/$id", JSONObject(),
                            onSuccess = { directChatMessages = directChatMessages.filterNot { it.optString("attachment_id") == id }; statusText = it.optString("message") },
                            onError = ::notifyError
                        )
                    },
                    onDismiss = { directChat = null }
                )
            }
            chatRequest?.let { request ->
                ChatDialog(request = request, user = user!!, messages = chatMessages,
                    onRefresh = { ApiClient.call("GET", "/api/requests/${request.optString("id")}/messages", onSuccess = {
                        chatMessages = it.optJSONArray("messages").objects()
                        requests = requests.map { current -> if (current.optString("id") == request.optString("id")) JSONObject(current.toString()).put("unread_messages_count", 0) else current }
                    }, onError = ::notifyError) },
                    onSend = { message -> ApiClient.call("POST", "/api/requests/${request.optString("id")}/messages", JSONObject().put("body", message), onSuccess = { response -> response.optJSONObject("message")?.let { chatMessages = chatMessages + it } }, onError = ::notifyError) },
                    onAttach = { name, mime, base64 -> ApiClient.call("POST", "/api/requests/${request.optString("id")}/messages/attachment", JSONObject().put("name",name).put("mimeType",mime).put("base64",base64), onSuccess = { response -> response.optJSONObject("message")?.let { chatMessages = chatMessages + it } }, onError = ::notifyError) },
                    onDeleteAttachment = { id -> ApiClient.call("DELETE", "/api/chat-attachments/$id", JSONObject(), onSuccess = { chatMessages = chatMessages.filterNot { it.optString("attachment_id") == id }; statusText = it.optString("message") }, onError = ::notifyError) },
                    onDismiss = { chatRequest = null })
            }
            extensionRequest?.let { request ->
                ExtensionDialog(request = request, onDismiss = { extensionRequest = null }, onSubmit = { body ->
                    ApiClient.call("POST", "/api/agreements/${request.optString("agreement_id")}/extensions", body,
                        onSuccess = { extensionRequest = null; statusText = it.optString("message"); reload() },
                        onError = ::notifyError)
                })
            }
            selectedRequest?.let { request ->
                ProposalsDialog(
                    request = request,
                    proposals = offers,
                    onDismiss = { selectedRequest = null },
                    onAccept = { proposalId ->
                        ApiClient.call("POST", "/api/proposals/$proposalId/accept", JSONObject(),
                            onSuccess = { selectedRequest = null; statusText = it.optString("message"); reload() },
                            onError = ::notifyError)
                    }
                )
            }

            if (showAppearanceSettings) {
                AlertDialog(
                    onDismissRequest = { showAppearanceSettings = false },
                    title = { Text("Оформление окна", color = Navy) },
                    text = {
                        Column(
                            Modifier.fillMaxWidth().heightIn(max = 500.dp)
                                .verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Text(
                                "Выберите фон приложения. Настройка сохраняется отдельно для каждого вашего профиля на этом телефоне.",
                                color = Color.Gray,
                                fontSize = 12.sp
                            )
                            Text("Готовые фоны", color = Navy, fontWeight = FontWeight.Bold)
                            Row(
                                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                listOf(
                                    "default" to "Светлый",
                                    "sky" to "Небесный",
                                    "sand" to "Песочный",
                                    "mint" to "Мятный",
                                    "lavender" to "Лавандовый"
                                ).forEach { (key, label) ->
                                    FilterChip(
                                        selected = wallpaperPreset == key && wallpaperUri == null,
                                        onClick = { chooseBackgroundPreset(key) },
                                        label = { Text(label, fontSize = 11.sp) }
                                    )
                                }
                            }
                            OutlinedButton(
                                onClick = { wallpaperPicker.launch(arrayOf("image/*")) },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Выбрать фото из галереи")
                            }
                            wallpaperBitmap?.let { preview ->
                                Image(
                                    bitmap = preview,
                                    contentDescription = "Выбранный фон",
                                    modifier = Modifier.fillMaxWidth().height(110.dp)
                                        .clip(RoundedCornerShape(12.dp)),
                                    contentScale = ContentScale.Crop
                                )
                                Text("Выбрана ваша фотография", color = Blue, fontSize = 11.sp)
                            }
                            if (wallpaperUri != null && wallpaperBitmap == null) {
                                Text("Загружаем выбранное фото…", color = Color.Gray, fontSize = 11.sp)
                            }
                            if (wallpaperUri != null) {
                                TextButton(
                                    onClick = { chooseBackgroundPreset("default") },
                                    modifier = Modifier.align(Alignment.Start)
                                ) { Text("Убрать фото и вернуть стандартный фон") }
                            }
                        }
                    },
                    confirmButton = {
                        TextButton(onClick = { showAppearanceSettings = false }) { Text("Готово") }
                    }
                )
            }
        }
    }
}

@Composable
private fun MoreScreen(
    role: String,
    unreadDirectCount: Int,
    unreadServiceCount: Int,
    unreadComplaintCount: Int,
    unreadChamberCount: Int,
    onNavigate: (String) -> Unit
) {
    val entries = buildList {
        add(Triple("Сообщения", "Личные переписки с юристами и адвокатами", Icons.Default.ChatBubbleOutline))
        if (role in listOf("CLIENT", "CONSULTANT", "ADVOCATE")) {
            add(Triple("Заявки", "Обращения и сообщения по юридическим услугам", Icons.Default.Assignment))
        }
        add(Triple("Каталог юристов", "Найти специалиста и написать ему напрямую", Icons.Default.Person))
        add(Triple("Рейтинг юристов и адвокатов Казахстана", "Сравнить специалистов по правовым направлениям и показателям выполненных услуг", Icons.Default.Gavel))
        add(Triple("Жалобы на юристов", "Подать обращение и отслеживать рассмотрение", Icons.Default.Assignment))
        add(Triple("Палаты юридических консультантов", "Сведения о палатах и членстве консультантов", Icons.Default.AccountBalance))
        if (role in listOf("CLIENT", "CONSULTANT", "ADVOCATE")) {
            add(Triple("Юридические консультации", "Запись на встречу и управление расписанием", Icons.Default.Gavel))
        }
        add(Triple("Бесплатный помощник", "Бесплатная справочная помощь по правовым вопросам", Icons.Default.Person))
        add(Triple("База знаний", "Справочные материалы и правовые статьи", Icons.Default.Home))
        add(Triple("О приложении", "Возможности платформы «Заң Қызметі»", Icons.Default.Assignment))
        add(Triple("Поддержка", "Помощь по работе с платформой", Icons.Default.Refresh))
    }
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp)) {
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("НАВИГАЦИЯ ПЛАТФОРМЫ", color = Color.White.copy(alpha = .7f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text("Ещё", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold)
                    Text("Все дополнительные сервисы в одном месте", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                }
                Icon(Icons.Default.Gavel, contentDescription = null, tint = Color.White, modifier = Modifier.size(30.dp))
            }
        }
        Spacer(Modifier.height(12.dp))
        Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(18.dp)) {
            Column {
                entries.forEachIndexed { index, (title, description, icon) ->
                    val unreadForEntry = when (title) {
                        "Сообщения" -> unreadDirectCount
                        "Заявки" -> unreadServiceCount
                        "Жалобы на юристов" -> unreadComplaintCount
                        "Палаты юридических консультантов" -> unreadChamberCount
                        else -> 0
                    }
                    Row(
                        Modifier.fillMaxWidth().clickable { onNavigate(when (title) {
                            "Жалобы на юристов" -> "Жалобы"
                            "Палаты юридических консультантов" -> "Палаты"
                            "Юридические консультации" -> "Консультации"
                            "Бесплатный помощник" -> "Помощник"
                            "Каталог юристов" -> "Консультанты"
                            "Рейтинг юристов и адвокатов Казахстана" -> "Рейтинг специалистов"
                            else -> title
                        }) }.padding(horizontal = 14.dp, vertical = 13.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Box(Modifier.size(42.dp).background(if (index == 0) Color(0xFFFFE8EA) else SoftBlue, RoundedCornerShape(13.dp)), contentAlignment = Alignment.Center) {
                            Icon(icon, contentDescription = null, tint = if (index == 0) Red else Blue, modifier = Modifier.size(23.dp))
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(title, color = Navy, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(description, color = Color.Gray, fontSize = 10.sp, lineHeight = 13.sp)
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            if (unreadForEntry > 0) {
                                Box(
                                    Modifier.sizeIn(minWidth = 22.dp, minHeight = 22.dp)
                                        .background(Red, RoundedCornerShape(50))
                                        .padding(horizontal = 5.dp, vertical = 3.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(unreadForEntry.coerceAtMost(99).toString(), color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                            Text("›", color = Blue, fontSize = 25.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                    if (index != entries.lastIndex) Divider(color = Pale, thickness = 1.dp)
                }
            }
        }
    }
}

@Composable
private fun InfoScreen(
    title: String,
    role: String,
    onComplaints: () -> Unit,
    onChambers: () -> Unit,
    onProfile: () -> Unit
) {
    val support = title == "Поддержка"
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Card(shape = RoundedCornerShape(22.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
                Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text(if (support) "ЦЕНТР ПОМОЩИ" else "О ПЛАТФОРМЕ", color = Color.White.copy(alpha = .72f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text(if (support) "Поддержка" else "Заң Қызметі", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold)
                    Text(
                        if (support) "Подсказки по разделам приложения и действиям при возникновении вопросов."
                        else "Цифровая площадка для взаимодействия клиентов, юридических консультантов и палат.",
                        color = Color.White.copy(alpha = .86f), fontSize = 12.sp, lineHeight = 18.sp
                    )
                }
            }
        }
        if (!support) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.fillMaxWidth().padding(15.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Основные возможности", color = Navy, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text("• Клиент публикует заявку и указывает желаемый бюджет.")
                        Text("• Консультанты направляют предложения, клиент выбирает специалиста.")
                        Text("• Стороны согласуют договор, сроки и результат услуги.")
                        Text("• Палата рассматривает обращения и проверяет профили своих консультантов.")
                        Text("• В приложении есть каталог, расписание консультаций, чат и правовая база.")
                    }
                }
            }
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.fillMaxWidth().padding(15.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Версия приложения", color = Navy, fontWeight = FontWeight.Bold)
                        Text("0.5.2 · Android", color = Blue)
                        Text("Сведения и правовые материалы в приложении носят информационный характер. Проверяйте актуальные нормы по официальным источникам.", color = Color.Gray, fontSize = 11.sp)
                    }
                }
            }
        } else {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.fillMaxWidth().padding(15.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                        Text("Как получить помощь", color = Navy, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text("Не удаётся найти специалиста? Откройте каталог и проверьте регион, специализацию и статус профиля.")
                        Text("Нужно сообщить о качестве юридической услуги? Подайте обращение в разделе жалоб и приложите относящиеся к ситуации сведения.")
                        Text("Вопрос связан с членством или проверкой консультанта? Откройте раздел палат.")
                        Text("Техническая ошибка? Укажите модель телефона, версию Android и название раздела, в котором возникла проблема.")
                    }
                }
            }
        }
        item {
            Text(if (support) "Быстрый переход" else "Разделы платформы", color = Navy, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = onComplaints, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                    Icon(Icons.Default.Assignment, contentDescription = null); Spacer(Modifier.width(8.dp)); Text("Жалобы и обращения")
                }
                OutlinedButton(onClick = onChambers, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                    Icon(Icons.Default.AccountBalance, contentDescription = null); Spacer(Modifier.width(8.dp)); Text("Палаты и членство")
                }
                OutlinedButton(onClick = onProfile, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                    Icon(Icons.Default.Person, contentDescription = null); Spacer(Modifier.width(8.dp)); Text("Мой профиль")
                }
            }
        }
        item {
            Text(
                if (role == "CHAMBER") "Кабинет палаты предназначен для работы с обращениями, участниками и статусами проверки."
                else "Не передавайте другим лицам пароль, коды подтверждения и доступ к банковским приложениям.",
                color = Color.Gray, fontSize = 11.sp, lineHeight = 16.sp
            )
        }
    }
}

@Composable
private fun AuthScreen(
    busy: Boolean,
    status: String,
    onAuth: (Boolean, String, String, String, String, String, String, String, String, String) -> Unit
) {
    var register by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordConfirmation by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("CLIENT") }
    var chamberName by remember { mutableStateOf("") }
    var chamberRegion by remember { mutableStateOf("") }
    var chamberEmail by remember { mutableStateOf("") }
    var advocateLicense by remember { mutableStateOf("") }
    var advocateLicenseDate by remember { mutableStateOf("") }

    Column(
        Modifier.fillMaxSize().background(Pale).verticalScroll(rememberScrollState()).padding(22.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Card(shape = RoundedCornerShape(26.dp), colors = CardDefaults.cardColors(containerColor = Navy), elevation = CardDefaults.cardElevation(5.dp)) {
            Column(Modifier.fillMaxWidth().padding(22.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(46.dp).background(Color.White.copy(alpha = .14f), RoundedCornerShape(14.dp)), contentAlignment = Alignment.Center) {
                        Icon(Icons.Default.Gavel, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
                    }
                    Spacer(Modifier.width(12.dp))
                    Column {
                        Text("ЗАҢ ҚЫЗМЕТІ", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold)
                        Text("ПЛАТФОРМА ЮРИДИЧЕСКОЙ ПОМОЩИ", color = Color.White.copy(alpha = .72f), fontSize = 9.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Text("Юридическая помощь на понятных и согласованных условиях", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                Box(Modifier.fillMaxWidth().height(4.dp).background(Red, RoundedCornerShape(5.dp)))
            }
        }
        Spacer(Modifier.height(22.dp))
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (register) "Создание аккаунта" else "Войти", color = Navy, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                if (register) {
                    OutlinedTextField(
                        name, { name = it },
                        label = { Text(if (role == "CHAMBER") "ФИО руководителя или представителя" else "ФИО") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                    Text("Выберите тип аккаунта", fontWeight = FontWeight.Medium, color = Navy)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = role == "CLIENT", onClick = { role = "CLIENT" }, label = { Text("Клиент") })
                        FilterChip(selected = role == "CONSULTANT", onClick = { role = "CONSULTANT" }, label = { Text("Юр. консультант") })
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(selected = role == "ADVOCATE", onClick = { role = "ADVOCATE" }, label = { Text("Адвокат") })
                        FilterChip(selected = role == "CHAMBER", onClick = { role = "CHAMBER" }, label = { Text("Палата") })
                    }
                    if (role == "ADVOCATE") {
                        Text("Сведения об адвокатской лицензии", color = Navy, fontWeight = FontWeight.SemiBold)
                        OutlinedTextField(
                            advocateLicense, { advocateLicense = it },
                            label = { Text("Номер лицензии") }, modifier = Modifier.fillMaxWidth(), singleLine = true
                        )
                        CalendarDateField(
                            label = "Дата выдачи лицензии (необязательно)",
                            value = advocateLicenseDate,
                            onValueChange = { advocateLicenseDate = it }
                        )
                        Text("Сведения проверяет выбранная палата внутри платформы. Подключения к государственным реестрам нет.", color = Color.Gray, fontSize = 11.sp)
                    }
                    if (role == "CHAMBER") {
                        OutlinedTextField(chamberName, { chamberName = it }, label = { Text("Полное название палаты") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                        OutlinedTextField(chamberRegion, { chamberRegion = it }, label = { Text("Регион") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                        OutlinedTextField(chamberEmail, { chamberEmail = it }, label = { Text("Электронная почта (необязательно)") }, modifier = Modifier.fillMaxWidth(), singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
                    }
                }
                OutlinedTextField(phone, { phone = it }, label = { Text("Номер телефона") }, modifier = Modifier.fillMaxWidth(), singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone))
                OutlinedTextField(password, { password = it }, label = { Text("Пароль (не менее 10 символов)") }, modifier = Modifier.fillMaxWidth(), singleLine = true, visualTransformation = PasswordVisualTransformation())
                if (register) {
                    OutlinedTextField(
                        passwordConfirmation,
                        { passwordConfirmation = it },
                        label = { Text("Повторите пароль") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        isError = passwordConfirmation.isNotEmpty() && passwordConfirmation != password
                    )
                    if (passwordConfirmation.isNotEmpty() && passwordConfirmation != password) {
                        Text("Пароли не совпадают. Проверьте повторный ввод.", color = Red, fontSize = 11.sp)
                    } else if (passwordConfirmation.isNotEmpty() && passwordConfirmation == password) {
                        Text("Пароли совпадают.", color = Color(0xFF16804A), fontSize = 11.sp)
                    }
                }
                if (status.isNotBlank()) Text(status, color = Red, fontSize = 12.sp)
                Button(
                    onClick = {
                        onAuth(
                            register, name.trim(), phone.trim(), password, role,
                            chamberName.trim(), chamberRegion.trim(), chamberEmail.trim(),
                            advocateLicense.trim(), advocateLicenseDate.trim()
                        )
                    },
                    enabled = !busy && phone.isNotBlank() && password.length >= (if (register) 10 else 1) &&
                        (!register || passwordConfirmation == password) &&
                        (!register || name.trim().length >= 2) &&
                        (!register || role != "CHAMBER" || (chamberName.trim().length >= 3 && chamberRegion.trim().length >= 2)) &&
                        (!register || role != "ADVOCATE" || advocateLicense.trim().length >= 2) &&
                        (!register || role != "ADVOCATE" || advocateLicenseDate.isBlank() || Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(advocateLicenseDate.trim())),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (busy) "Подключение к сервису…" else if (register) "Создать аккаунт" else "Войти")
                }
                TextButton(onClick = { register = !register; passwordConfirmation = "" }) {
                    Text(if (register) "Уже есть аккаунт? Войти" else "Нет аккаунта? Зарегистрироваться")
                }
                if (register) {
                    Text(
                        when (role) {
                            "CLIENT" -> "Клиентский аккаунт создаётся сразу."
                            "CONSULTANT" -> "Юридический консультант регистрируется самостоятельно. Подтверждение профиля выполняется палатой."
                            "ADVOCATE" -> "Адвокат регистрируется отдельно от юридического консультанта. Лицензия и профиль рассматриваются палатой."
                            else -> "Палата регистрируется самостоятельно и проходит внутреннюю проверку платформы."
                        },
                        color = Color.Gray, fontSize = 11.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun AssistantScreen(
    conversations: List<JSONObject>,
    conversationId: String,
    messages: List<JSONObject>,
    busy: Boolean,
    onOpenConversation: (String) -> Unit,
    onNewConversation: () -> Unit,
    onDeleteConversation: (String) -> Unit,
    onAsk: (String) -> Unit
) {
    val context = LocalContext.current
    var draft by remember { mutableStateOf("") }
    val messageListState = rememberLazyListState()
    LaunchedEffect(messages.size, busy) {
        if (messages.isNotEmpty()) messageListState.animateScrollToItem(messages.lastIndex)
    }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(7.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Бесплатный помощник", color = Navy, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                Text("Справочная помощь по правовым вопросам", color = Color.Gray, fontSize = 10.sp)
            }
            Surface(color = Color(0xFFE2F4E8), shape = RoundedCornerShape(50)) {
                Row(
                    Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    Box(Modifier.size(7.dp).background(Color(0xFF16804A), RoundedCornerShape(50)))
                    Text("Бесплатно", color = Color(0xFF167447), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                }
            }
            TextButton(onClick = onNewConversation, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)) {
                Text("＋ Новый", color = Red, fontSize = 11.sp)
            }
        }
        if (conversations.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                conversations.forEach { item ->
                    val id = item.optString("id")
                    val selected = id == conversationId
                    Surface(
                        color = if (selected) SoftBlue else Color.White,
                        shape = RoundedCornerShape(18.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TextButton(
                                onClick = { if (!selected) onOpenConversation(id) },
                                contentPadding = PaddingValues(start = 10.dp, end = 2.dp, top = 3.dp, bottom = 3.dp)
                            ) {
                                Text(
                                    item.optString("title", "Консультация"),
                                    color = if (selected) Blue else Color.DarkGray,
                                    maxLines = 1,
                                    fontSize = 10.sp
                                )
                            }
                            IconButton(onClick = { onDeleteConversation(id) }, modifier = Modifier.size(28.dp)) {
                                Icon(Icons.Default.Delete, contentDescription = "Удалить диалог", tint = Red, modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                }
            }
        }
        Surface(
            Modifier.weight(1f).fillMaxWidth(),
            color = Color(0xFFECE5DD),
            shape = RoundedCornerShape(16.dp)
        ) {
            LazyColumn(
                state = messageListState,
                modifier = Modifier.fillMaxSize().padding(horizontal = 8.dp, vertical = 8.dp),
                contentPadding = PaddingValues(vertical = 3.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (messages.isEmpty()) {
                    item {
                        Column(
                            Modifier.fillMaxWidth(.94f)
                                .background(Color.White, RoundedCornerShape(16.dp))
                                .padding(13.dp),
                            verticalArrangement = Arrangement.spacedBy(5.dp)
                        ) {
                            Text("Здравствуйте! Чем могу помочь?", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(
                                "Опишите ситуацию обычными словами: что произошло, когда и какого результата вы ожидаете. Можно задавать уточняющие вопросы в этом же чате.",
                                color = Color.DarkGray, fontSize = 12.sp, lineHeight = 17.sp
                            )
                            Text(
                                "Не отправляйте пароли, SMS-коды, данные банковских карт и лишние персональные сведения.",
                                color = Color.Gray, fontSize = 10.sp
                            )
                        }
                    }
                }
                items(messages, key = { it.optString("id") }) { message ->
                    val assistant = message.optString("role") == "ASSISTANT"
                    Column(
                        Modifier.fillMaxWidth(if (assistant) 1f else .94f)
                            .wrapContentWidth(if (assistant) Alignment.Start else Alignment.End)
                            .background(if (assistant) Color.White else Color(0xFFD9FDD3), RoundedCornerShape(16.dp))
                            .padding(11.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Text(if (assistant) "Помощник" else "Вы",
                            color = if (assistant) Blue else Color(0xFF167447),
                            fontWeight = FontWeight.Bold, fontSize = 10.sp)
                        Text(message.optString("content"), color = Color.DarkGray, fontSize = 13.sp, lineHeight = 18.sp)
                        if (assistant) {
                            val sources = message.optJSONArray("citations").objects()
                            if (sources.isNotEmpty()) {
                                Text("Источники для проверки", color = Navy, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                sources.forEachIndexed { index, source ->
                                    TextButton(
                                        onClick = {
                                            val sourceUrl = source.optString("url")
                                            if (sourceUrl.startsWith("https://")) {
                                                try { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(sourceUrl))) }
                                                catch (_: Exception) { }
                                            }
                                        },
                                        contentPadding = PaddingValues(horizontal = 2.dp, vertical = 0.dp)
                                    ) {
                                        Text("${index + 1}. " + source.optString("title", "Официальный источник"), fontSize = 10.sp, maxLines = 2, color = Blue)
                                    }
                                }
                            }
                            if (message.optString("model").isNotBlank()) {
                                Text("Автоматизированный справочный ответ", color = Color.Gray, fontSize = 9.sp)
                            }
                        }
                    }
                }
                if (busy) item {
                    Row(
                        Modifier.fillMaxWidth().background(Color.White, RoundedCornerShape(14.dp)).padding(11.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        CircularProgressIndicator(Modifier.size(17.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("Готовим ответ…", color = Blue, fontSize = 11.sp)
                    }
                }
            }
        }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            OutlinedTextField(
                value = draft, onValueChange = { draft = it.take(8000) },
                placeholder = { Text("Напишите сообщение…") },
                modifier = Modifier.weight(1f), maxLines = 4, shape = RoundedCornerShape(22.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Color(0xFF128C7E),
                    focusedLabelColor = Color(0xFF128C7E)
                )
            )
            Button(
                onClick = {
                    val text = draft.trim()
                    if (text.length >= 3 && !busy) { onAsk(text); draft = "" }
                },
                enabled = draft.trim().length >= 3 && !busy,
                shape = RoundedCornerShape(50),
                contentPadding = PaddingValues(horizontal = 13.dp, vertical = 13.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF128C4A))
            ) { Text("➤", fontSize = 18.sp, color = Color.White) }
        }
        Text(
            "Ответ справочный, не является юридическим заключением. Проверяйте актуальность законодательства.",
            color = Color.Gray, fontSize = 9.sp, lineHeight = 12.sp
        )
    }
}
@Composable
private fun KnowledgeScreen(
    articles: List<JSONObject>,
    selectedArticle: JSONObject?,
    onRefresh: () -> Unit,
    onOpen: (JSONObject) -> Unit,
    onCloseArticle: () -> Unit
) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 15.dp, bottom = 15.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("СПРАВОЧНЫЕ МАТЕРИАЛЫ", color = Color.White.copy(alpha = .72f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text("Правовая база", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                    Text("Памятки и проверенные источники", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                }
                IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Color.White) }
            }
        }
        Text("Перед применением проверяйте актуальную редакцию закона на официальном источнике.", color = Color.Gray, fontSize = 11.sp)
        if (articles.isEmpty()) {
            Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(16.dp)) {
                Text("Материалы загружаются или пока не опубликованы.", color = Color.Gray, modifier = Modifier.padding(16.dp))
            }
        } else LazyColumn(contentPadding=PaddingValues(vertical=4.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
            items(articles,key={it.optString("slug")}) { article ->
                Card(onClick={onOpen(article)},colors=CardDefaults.cardColors(containerColor=Color.White)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(5.dp)) {
                        Text(article.optString("category"),fontSize=11.sp,color=Blue)
                        Text(article.optString("title"),fontWeight=FontWeight.Bold,color=Navy)
                        Text(article.optString("summary"),fontSize=13.sp,color=Color.DarkGray)
                        Text("Проверено: ${article.optString("verified_at")}",fontSize=10.sp,color=Color.Gray)
                    }
                }
            }
        }
    }
    selectedArticle?.let { article ->
        AlertDialog(onDismissRequest=onCloseArticle,title={Text(article.optString("title"))},text={
            Column(Modifier.heightIn(max=420.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Text(article.optString("content"))
                Text("Источник: ${article.optString("source_url")}",color=Blue,fontSize=12.sp)
                Text("Дата проверки: ${article.optString("verified_at")}",color=Color.Gray,fontSize=11.sp)
            }
        },confirmButton={TextButton(onClick=onCloseArticle){Text("Закрыть")}})
    }
}

@Composable
private fun ConsultationsScreen(
    user: JSONObject,
    bookings: List<JSONObject>,
    consultants: List<JSONObject>,
    slots: List<JSONObject>,
    selectedConsultantId: String,
    onRefresh: () -> Unit,
    onLoadSlots: (String) -> Unit,
    onBook: (String,String) -> Unit,
    onAddSlot: (String,String,String,String) -> Unit,
    onRespond: (String,String) -> Unit,
    busy: Boolean
) {
    var topic by remember { mutableStateOf("") }
    var startDate by remember { mutableStateOf("") }
    var endDate by remember { mutableStateOf("") }
    var startTime by remember { mutableStateOf("10:00") }
    var endTime by remember { mutableStateOf("11:00") }
    var format by remember { mutableStateOf("ONLINE") }
    var location by remember { mutableStateOf("") }
    var slotValidation by remember { mutableStateOf("") }
    val role=user.optString("role")
    Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 14.dp, bottom = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("РАСПИСАНИЕ И ЗАПИСЬ", color = Color.White.copy(alpha = .72f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text("Консультации", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                    Text(if (role in listOf("CONSULTANT", "ADVOCATE")) "Управляйте временем приёма" else "Выберите специалиста и время", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                }
                IconButton(onClick=onRefresh){Icon(Icons.Default.Refresh,contentDescription="Обновить",tint=Color.White)}
            }
        }
        if(role in listOf("CONSULTANT","ADVOCATE")) {
            Text("Укажите свободное время, в которое клиенты смогут записаться на консультацию.",color=Color.Gray,fontSize=12.sp)
            CalendarDateField("Дата начала консультаций", startDate, { startDate = it; slotValidation = "" })
            OutlinedTextField(value=startTime,onValueChange={startTime=it.filter { ch -> ch.isDigit() || ch == ':' }.take(5);slotValidation=""},label={Text("Время начала (чч:мм)")},placeholder={Text("10:00")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            CalendarDateField("Дата окончания консультаций", endDate, { endDate = it; slotValidation = "" })
            OutlinedTextField(value=endTime,onValueChange={endTime=it.filter { ch -> ch.isDigit() || ch == ':' }.take(5);slotValidation=""},label={Text("Время окончания (чч:мм)")},placeholder={Text("11:00")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            OutlinedTextField(value=location,onValueChange={location=it},label={Text("Адрес (если офлайн)")},modifier=Modifier.fillMaxWidth())
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                FilterChip(selected=format=="ONLINE",onClick={format="ONLINE"},label={Text("Онлайн")})
                FilterChip(selected=format=="OFFLINE",onClick={format="OFFLINE"},label={Text("Офлайн")})
            }
            if (slotValidation.isNotBlank()) Text(slotValidation, color = Red, fontSize = 11.sp)
            Button(
                onClick = {
                    val appointmentStart = parseAppointmentDateTime(
                        startDate.takeIf { it.isNotBlank() }?.let { pickerDateDisplay(it) + ", " + startTime }.orEmpty()
                    )
                    val appointmentEnd = parseAppointmentDateTime(
                        endDate.takeIf { it.isNotBlank() }?.let { pickerDateDisplay(it) + ", " + endTime }.orEmpty()
                    )
                    when {
                        appointmentStart == null || appointmentEnd == null -> slotValidation = "Выберите дату в календаре и укажите время в формате чч:мм."
                        appointmentStart <= Date() -> slotValidation = "Время начала должно быть в будущем."
                        appointmentEnd <= appointmentStart -> slotValidation = "Время окончания должно быть позже начала."
                        appointmentEnd.time - appointmentStart.time > 4 * 60 * 60 * 1000L -> slotValidation = "Один интервал не может превышать 4 часа."
                        format == "OFFLINE" && location.isBlank() -> slotValidation = "Для очной консультации укажите адрес."
                        else -> {
                            slotValidation = ""
                            onAddSlot(appointmentDateToIso(appointmentStart), appointmentDateToIso(appointmentEnd), format, location.trim())
                            startDate = ""; endDate = ""; startTime = "10:00"; endTime = "11:00"; location = ""
                        }
                    }
                },
                enabled = startDate.isNotBlank() && endDate.isNotBlank() && startTime.length == 5 && endTime.length == 5 && !busy,
                modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Red)
            ) { Text("Опубликовать время") }
        } else {
            Text("Выберите специалиста, чтобы посмотреть свободное время.",color=Color.Gray,fontSize=12.sp)
            LazyColumn(Modifier.weight(1f,false),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                items(consultants,key={it.optString("id")}) { consultant ->
                    OutlinedButton(onClick={onLoadSlots(consultant.optString("id"))},modifier=Modifier.fillMaxWidth()) {
                        Text("${consultant.optString("full_name")} · ${consultant.optString("region")}")
                    }
                }
            }
            if(selectedConsultantId.isNotBlank()) {
                Text("Свободное время",fontWeight=FontWeight.Bold,color=Navy)
                slots.forEach { slot ->
                    Card(colors=CardDefaults.cardColors(containerColor=Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(10.dp)) {
                            Text("${formatTimestamp(slot.optString("starts_at"))} — ${formatTimestamp(slot.optString("ends_at"))}",fontWeight=FontWeight.Bold)
                            Text(if(slot.optString("service_format")=="ONLINE")"Онлайн" else "Офлайн · ${slot.optString("location")}",fontSize=12.sp,color=Color.Gray)
                            OutlinedTextField(value=topic,onValueChange={topic=it},label={Text("Тема консультации")},modifier=Modifier.fillMaxWidth())
                            Button(onClick={onBook(slot.optString("id"),topic)},enabled=topic.trim().length>=5&&!busy){Text("Записаться")}
                        }
                    }
                }
                if(slots.isEmpty()) Text("Пока нет доступного времени для записи.",color=Color.Gray)
            }
        }
        Text("Мои записи",fontWeight=FontWeight.Bold,color=Navy)
        LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)) {
            items(bookings,key={it.optString("id")}) { booking ->
                Card(colors=CardDefaults.cardColors(containerColor=Color.White)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp),verticalArrangement=Arrangement.spacedBy(5.dp)) {
                        Text(if(role=="CLIENT")"Консультант: ${booking.optString("consultant_name")}" else "Клиент: ${booking.optString("client_name")}",fontWeight=FontWeight.Bold,color=Navy)
                        Text(booking.optString("topic"))
                        Text("${formatTimestamp(booking.optString("starts_at"))} · ${statusLabel(booking.optString("status"))}",fontSize=12.sp,color=Blue)
                        val counterpartDeletedAt = if (role == "CLIENT") booking.optString("consultant_deleted_at") else booking.optString("client_deleted_at")
                        if (counterpartDeletedAt.isNotBlank() && counterpartDeletedAt != "null") {
                            Text("Профиль удалён · ${formatTimestamp(counterpartDeletedAt)}", color = Red, fontSize = 11.sp)
                        }
                        if(role in listOf("CONSULTANT","ADVOCATE")&&booking.optString("status")=="PENDING") Row {
                            TextButton(onClick={onRespond(booking.optString("id"),"CONFIRMED")}){Text("Подтвердить")}
                            TextButton(onClick={onRespond(booking.optString("id"),"CANCELLED")}){Text("Отменить")}
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeScreen(
    user: JSONObject,
    requests: List<JSONObject>,
    complaints: List<JSONObject>,
    onRequests: () -> Unit,
    onChambers: () -> Unit,
    onProfile: () -> Unit,
    onCreate: () -> Unit,
    onAssistant: () -> Unit,
    onKnowledge: () -> Unit,
    onConsultations: () -> Unit,
    onRefresh: () -> Unit
) {
    val role = user.optString("role")
    val name = user.optString("full_name", "пользователь").substringBefore(" ")
    val chamberRole = role == "CHAMBER"
    val activeCount = if (chamberRole) complaints.count { it.optString("status") !in listOf("RESOLVED", "REJECTED") }
        else requests.count { it.optString("status") !in listOf("COMPLETED", "CLOSED", "CANCELLED") }
    val completedCount = if (chamberRole) complaints.size - activeCount else requests.size - activeCount
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Добро пожаловать,", color = Color(0xFF718096), fontSize = 13.sp)
                    Text(name, color = Navy, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
                }
                Surface(
                    modifier = Modifier.clickable(onClick = onProfile),
                    color = Color.White, shape = RoundedCornerShape(16.dp), shadowElevation = 2.dp
                ) {
                    Box(Modifier.size(46.dp), contentAlignment = Alignment.Center) {
                        Icon(Icons.Default.Person, contentDescription = "Профиль", tint = Blue, modifier = Modifier.size(25.dp))
                    }
                }
            }
        }
        item {
            Card(
                shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = Navy),
                elevation = CardDefaults.cardElevation(defaultElevation = 5.dp)
            ) {
                Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Surface(color = Color.White.copy(alpha = .13f), shape = RoundedCornerShape(50)) {
                            Text("ЗАҢ ҚЫЗМЕТІ", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp))
                        }
                        Spacer(Modifier.weight(1f))
                        Box(Modifier.size(9.dp).background(Red, RoundedCornerShape(50)))
                    }
                    Text(
                        if (role == "CLIENT") "Найдите своего юридического специалиста"
                        else if (role in listOf("CONSULTANT", "ADVOCATE")) "Ваши знания помогают решать важные вопросы"
                        else "Контроль качества юридической помощи",
                        color = Color.White, fontSize = 21.sp, lineHeight = 27.sp, fontWeight = FontWeight.Bold
                    )
                    Text(
                        if (role == "CLIENT") "Опишите задачу, укажите свою цену и выберите подходящее предложение."
                        else if (role in listOf("CONSULTANT", "ADVOCATE")) "Получайте обращения, предлагайте условия и ведите работу с клиентами."
                        else "Рассматривайте жалобы, проверяйте специалистов и контролируйте качество услуг.",
                        color = Color.White.copy(alpha = .82f), fontSize = 13.sp, lineHeight = 19.sp
                    )
                    Button(
                        onClick = if (role == "CLIENT") onCreate else onRequests,
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Red, contentColor = Color.White)
                    ) {
                        Text(if (role == "CLIENT") "＋  Разместить заявку" else if (role in listOf("CONSULTANT", "ADVOCATE")) "Открыть заявки" else "Открыть жалобы",
                            fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                Card(Modifier.weight(1f), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(if (chamberRole) "АКТИВНЫЕ ЖАЛОБЫ" else "АКТИВНЫЕ", color = Color(0xFF718096), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        Text(activeCount.toString(), color = Navy, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
                        Text(if (chamberRole) "обращения клиентов" else "заявки и обращения", color = Color.Gray, fontSize = 10.sp)
                    }
                }
                Card(Modifier.weight(1f), shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(if (chamberRole) "РАССМОТРЕНО" else "ЗАВЕРШЕНО", color = Color(0xFF718096), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        Text(completedCount.toString(), color = Blue, fontSize = 25.sp, fontWeight = FontWeight.ExtraBold)
                        Text(if (chamberRole) "жалоб закрыто" else "услуг завершено", color = Color.Gray, fontSize = 10.sp)
                    }
                }
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Быстрые действия", color = Navy, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                TextButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Blue); Text("Обновить") }
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Card(onClick = onRequests, modifier = Modifier.weight(1f), shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                            Box(Modifier.size(38.dp).background(SoftBlue, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Assignment, contentDescription = null, tint = Blue)
                            }
                            Text(if (chamberRole) "Жалобы палаты" else "Мои заявки", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(if (chamberRole) "Обращения и результаты" else "Статусы и предложения", color = Color.Gray, fontSize = 10.sp)
                        }
                    }
                    Card(onClick = onAssistant, modifier = Modifier.weight(1f), shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                            Box(Modifier.size(38.dp).background(Color(0xFFFFE9EC), RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Gavel, contentDescription = null, tint = Red)
                            }
                            Text("Бесплатный помощник", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text("Задать вопрос бесплатно", color = Color.Gray, fontSize = 10.sp)
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Card(onClick = onKnowledge, modifier = Modifier.weight(1f), shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                            Box(Modifier.size(38.dp).background(SoftBlue, RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                                Icon(Icons.Default.Home, contentDescription = null, tint = Blue)
                            }
                            Text("База знаний", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text("Правовая информация", color = Color.Gray, fontSize = 10.sp)
                        }
                    }
                    if (role in listOf("CLIENT", "CONSULTANT", "ADVOCATE")) {
                        Card(onClick = onConsultations, modifier = Modifier.weight(1f), shape = RoundedCornerShape(18.dp),
                            colors = CardDefaults.cardColors(containerColor = Color.White)) {
                            Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                Box(Modifier.size(38.dp).background(Color(0xFFFFE9EC), RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                                    Icon(Icons.Default.Person, contentDescription = null, tint = Red)
                                }
                                Text("Консультации", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                Text("Запись и расписание", color = Color.Gray, fontSize = 10.sp)
                            }
                        }
                    } else {
                        Card(onClick = onChambers, modifier = Modifier.weight(1f), shape = RoundedCornerShape(18.dp),
                            colors = CardDefaults.cardColors(containerColor = Color.White)) {
                            Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                Box(Modifier.size(38.dp).background(Color(0xFFFFE9EC), RoundedCornerShape(12.dp)), contentAlignment = Alignment.Center) {
                                    Icon(Icons.Default.AccountBalance, contentDescription = null, tint = Red)
                                }
                                Text("Кабинет палаты", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                Text("Членство и проверка юристов", color = Color.Gray, fontSize = 10.sp)
                            }
                        }
                    }
                }
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(if (role == "CLIENT") "Последние заявки" else if (chamberRole) "Последние жалобы" else "Последние обращения", color = Navy, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                TextButton(onClick = onRequests) { Text("Все", color = Blue) }
            }
        }
        val hasRecentItems = if (chamberRole) complaints.isNotEmpty() else requests.isNotEmpty()
        if (!hasRecentItems) {
            item {
                Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                    Column(Modifier.fillMaxWidth().padding(18.dp), horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.Assignment, contentDescription = null, tint = Blue, modifier = Modifier.size(30.dp))
                        Text(if (chamberRole) "Пока нет жалоб" else "Пока нет заявок", color = Navy, fontWeight = FontWeight.Bold)
                        Text(if (chamberRole) "Новые обращения клиентов вашей палате будут отображаться здесь."
                            else "Создайте первую заявку или вернитесь сюда позже — новые обращения появятся в этом разделе.",
                            color = Color.Gray, fontSize = 12.sp)
                    }
                }
            }
        } else if (chamberRole) {
            items(complaints.take(3), key = { it.optString("id") }) { item ->
                Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                    Column(Modifier.fillMaxWidth().padding(15.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(item.optString("subject"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text("Заявитель: " + item.optString("client_name", "Клиент"), color = Color.Gray, fontSize = 11.sp)
                        Text(statusLabel(item.optString("status")), color = Blue, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        } else {
            items(requests.take(3), key = { it.optString("id") }) { item ->
                Card(
                    modifier = Modifier.fillMaxWidth().clickable { onRequests() },
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White)
                ) {
                    Column(Modifier.fillMaxWidth().padding(15.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Заявка №${requestDisplayNumber(item)}", color = Blue, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                        Text(item.optString("title"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text(item.optString("category"), color = Color.Gray, fontSize = 11.sp)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(7.dp).background(if (item.optString("status") == "COMPLETED") Blue else Red, RoundedCornerShape(50)))
                            Spacer(Modifier.width(7.dp))
                            Text(statusLabel(item.optString("status")), color = Blue, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                            Spacer(Modifier.weight(1f))
                            Text("Открыть заявку  ›", color = Blue, fontSize = 10.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RequestsScreen(
    user: JSONObject,
    requests: List<JSONObject>,
    onRefresh: () -> Unit,
    onCreate: () -> Unit,
    onPropose: (JSONObject) -> Unit,
    onOffers: (JSONObject) -> Unit,
    onComplaint: (JSONObject) -> Unit,
    onGratitude: (JSONObject) -> Unit,
    onReview: (JSONObject) -> Unit,
    onCreateAgreement: (JSONObject) -> Unit,
    onAcceptAgreement: (JSONObject) -> Unit,
    onPay: (JSONObject) -> Unit,
    onViewDocuments: (JSONObject) -> Unit,
    onChat: (JSONObject) -> Unit,
    onComplete: (JSONObject) -> Unit,
    onConfirmCompletion: (JSONObject) -> Unit,
    onExtend: (JSONObject) -> Unit,
    onRespondExtension: (String,String) -> Unit,
    onTimeline: (JSONObject) -> Unit,
    onDelete: (JSONObject) -> Unit,
    onCancel: (JSONObject, String) -> Unit,
    onDownloadAgreement: (JSONObject) -> Unit,
    onDownloadAct: (JSONObject) -> Unit,
    busy: Boolean
) {
    val role = user.optString("role")
    var showHistory by remember { mutableStateOf(false) }
    var deleteConfirmation by remember { mutableStateOf<JSONObject?>(null) }
    var cancelConfirmation by remember { mutableStateOf<JSONObject?>(null) }
    var cancelReason by remember { mutableStateOf("Отсутствие необходимости") }
    var searchQuery by remember { mutableStateOf("") }
    val isCompleted: (JSONObject) -> Boolean = { item ->
        item.optString("completion_status") == "CONFIRMED" ||
            item.optString("agreement_status") == "COMPLETED" ||
            item.optString("status").uppercase(Locale.ROOT) in setOf("CLOSED", "CANCELLED", "COMPLETED", "RESOLVED")
    }
    val historyRequests = requests.filter(isCompleted)
    val activeRequests = requests.filterNot(isCompleted)
    val visibleRequests = if (showHistory) historyRequests else activeRequests
    val filteredRequests = if (role in listOf("CONSULTANT", "ADVOCATE") && searchQuery.isNotBlank()) {
        val query = searchQuery.trim()
        visibleRequests.filter { item ->
            listOf("title", "description", "category", "region")
                .any { field -> item.optString(field).contains(query, ignoreCase = true) }
        }
    } else visibleRequests
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 14.dp)) {
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("МОИ ОБРАЩЕНИЯ", color = Color.White.copy(alpha = .7f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text("Заявки", fontSize = 23.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                    Text(if (role == "CLIENT") "Ваши обращения и предложения специалистов" else "Открытые обращения клиентов", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                }
                IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Color.White) }
            }
        }
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Surface(Modifier.weight(1f), color = Color.White, shape = RoundedCornerShape(13.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("ТЕКУЩИЕ", color = Color.Gray, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                    Text(activeRequests.size.toString(), color = Navy, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold)
                }
            }
            Surface(Modifier.weight(1f), color = Color.White, shape = RoundedCornerShape(13.dp)) {
                Column(Modifier.padding(12.dp)) {
                    Text("ЗАВЕРШЁННЫЕ", color = Color.Gray, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                    Text(historyRequests.size.toString(), color = Navy, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold)
                }
            }
        }
        if (role == "CLIENT") {
            Button(onClick = onCreate, modifier = Modifier.fillMaxWidth().padding(top = 8.dp), shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Red)) { Text("＋  Создать заявку", fontWeight = FontWeight.Bold) }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (showHistory) {
                OutlinedButton(onClick = { showHistory = false }, modifier = Modifier.weight(1f)) { Text("Текущие (${activeRequests.size})") }
                Button(onClick = { showHistory = true }, modifier = Modifier.weight(1f)) { Text("История (${historyRequests.size})") }
            } else {
                Button(onClick = { showHistory = false }, modifier = Modifier.weight(1f)) { Text("Текущие (${activeRequests.size})") }
                OutlinedButton(onClick = { showHistory = true }, modifier = Modifier.weight(1f)) { Text("История (${historyRequests.size})") }
            }
        }
        if (role in listOf("CONSULTANT", "ADVOCATE")) {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it.take(120) },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Поиск заявки по словам…") },
                label = { Text("Найти заявку") },
                trailingIcon = {
                    if (searchQuery.isNotBlank()) {
                        TextButton(onClick = { searchQuery = "" }) { Text("Очистить") }
                    }
                },
                singleLine = true
            )
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (filteredRequests.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    if (searchQuery.isNotBlank()) "По вашему запросу ничего не найдено."
                    else if (showHistory) "Завершённых услуг пока нет."
                    else if (role in listOf("CONSULTANT", "ADVOCATE")) "Пока нет открытых или принятых заказов."
                    else "Пока нет текущих заявок.",
                    color = Color.Gray
                )
            }
        } else {
            LazyColumn(modifier = Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(filteredRequests, key = { it.optString("id") }) { item ->
                    RequestCard(
                        item = item,
                        role = role,
                        onPropose = { onPropose(item) },
                        onOffers = { onOffers(item) },
                        onComplaint = { onComplaint(item) },
                        onGratitude = { onGratitude(item) },
                        onReview = { onReview(item) },
                        onCreateAgreement = { onCreateAgreement(item) },
                        onAcceptAgreement = { onAcceptAgreement(item) },
                        onPay = { onPay(item) },
                        onViewDocuments = { onViewDocuments(item) },
                        onChat = { onChat(item) },
                        onComplete = { onComplete(item) },
                        onConfirmCompletion = { onConfirmCompletion(item) },
                        onExtend = { onExtend(item) },
                        onRespondExtension = onRespondExtension,
                        onTimeline = { onTimeline(item) },
                        onDeleteRequest = { deleteConfirmation = item },
                        onCancelRequest = { cancelConfirmation = item; cancelReason = "Отсутствие необходимости" },
                        onDownloadAgreement = { onDownloadAgreement(item) },
                        onDownloadAct = { onDownloadAct(item) }
                    )
                }
            }
        }
    }
    deleteConfirmation?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteConfirmation = null },
            title = { Text("Подтвердите удаление заявки") },
            text = { Text("Вы действительно хотите удалить эту заявку? Она будет скрыта из вашего списка. Это действие доступно только до принятия заявки исполнителем.") },
            confirmButton = {
                Button(onClick = { onDelete(target); deleteConfirmation = null },
                    colors = ButtonDefaults.buttonColors(containerColor = Red)) { Text("Да, удалить заявку") }
            },
            dismissButton = { TextButton(onClick = { deleteConfirmation = null }) { Text("Отмена") } }
        )
    }
    cancelConfirmation?.let { target ->
        AlertDialog(
            onDismissRequest = { cancelConfirmation = null },
            title = { Text("Закрыть принятую заявку?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Закрытие возможно, пока договор ещё не согласован обеими сторонами.")
                    OutlinedTextField(
                        value = cancelReason,
                        onValueChange = { cancelReason = it.take(1000) },
                        label = { Text("Причина закрытия") },
                        minLines = 2
                    )
                }
            },
            confirmButton = {
                Button(onClick = { onCancel(target, cancelReason.trim()); cancelConfirmation = null },
                    enabled = cancelReason.trim().length >= 5,
                    colors = ButtonDefaults.buttonColors(containerColor = Red)) { Text("Закрыть заявку") }
            },
            dismissButton = { TextButton(onClick = { cancelConfirmation = null }) { Text("Отмена") } }
        )
    }
}

@Composable
private fun CaseTimelineDialog(request: JSONObject, events: List<JSONObject>, onRefresh: () -> Unit, onAdd: (String,String) -> Unit, onDismiss: () -> Unit) {
    var title by remember { mutableStateOf("") }
    var details by remember { mutableStateOf("") }
    AlertDialog(onDismissRequest=onDismiss,title={Text("Электронный паспорт дела")},text={
        Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
            Text(request.optString("title"),fontWeight=FontWeight.Bold,color=Navy)
            Row(verticalAlignment=Alignment.CenterVertically) {
                Text("История событий",modifier=Modifier.weight(1f),fontWeight=FontWeight.Bold)
                TextButton(onClick=onRefresh){Text("Обновить")}
            }
            LazyColumn(Modifier.heightIn(max=260.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                items(events,key={it.optString("id")}) { event ->
                    Card(colors=CardDefaults.cardColors(containerColor=Pale)) {
                        Column(Modifier.fillMaxWidth().padding(9.dp)) {
                            Text(event.optString("title"),fontWeight=FontWeight.Bold,color=Navy)
                            if(event.optString("details").isNotBlank()) Text(event.optString("details"),fontSize=12.sp)
                            Text("${event.optString("actor_name")} · ${formatTimestamp(event.optString("created_at"))}",fontSize=10.sp,color=Color.Gray)
                        }
                    }
                }
            }
            Text("Добавить событие",fontWeight=FontWeight.Bold,color=Navy)
            OutlinedTextField(value=title,onValueChange={title=it},label={Text("Название")},modifier=Modifier.fillMaxWidth())
            OutlinedTextField(value=details,onValueChange={details=it},label={Text("Комментарий")},modifier=Modifier.fillMaxWidth(),minLines=2)
        }
    },confirmButton={Button(onClick={onAdd(title.trim(),details.trim());title="";details=""},enabled=title.trim().length>=3){Text("Добавить")}},
        dismissButton={TextButton(onClick=onDismiss){Text("Закрыть")}})
}

private fun requestDisplayNumber(item: JSONObject): String {
    val explicit = item.optString("request_number").takeIf { it.isNotBlank() && it != "null" }
    if (explicit != null) return explicit
    val rawId = item.optString("id")
    val digits = rawId.filter { it.isDigit() }
    return if (digits.isNotBlank()) digits.takeLast(8).padStart(6, '0') else rawId.takeLast(8).uppercase(Locale.ROOT)
}

@Composable
private fun RequestCard(
    item: JSONObject,
    role: String,
    onPropose: () -> Unit,
    onOffers: () -> Unit,
    onComplaint: () -> Unit,
    onGratitude: () -> Unit,
    onReview: () -> Unit,
    onCreateAgreement: () -> Unit,
    onAcceptAgreement: () -> Unit,
    onPay: () -> Unit,
    onViewDocuments: () -> Unit,
    onChat: () -> Unit,
    onComplete: () -> Unit,
    onConfirmCompletion: () -> Unit,
    onExtend: () -> Unit,
    onRespondExtension: (String,String) -> Unit,
    onTimeline: () -> Unit,
    onDeleteRequest: () -> Unit,
    onCancelRequest: () -> Unit,
    onDownloadAgreement: () -> Unit,
    onDownloadAct: () -> Unit
) {
    Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.fillMaxWidth().padding(16.dp)) {
            val unreadMessages = item.optInt("unread_messages_count", 0)
            val requestNumber = requestDisplayNumber(item)
            val requestClosed = item.optString("status").uppercase(Locale.ROOT) in listOf("CLOSED", "CANCELLED", "COMPLETED", "RESOLVED") ||
                item.optString("completion_status") == "CONFIRMED" || item.optString("agreement_status") == "COMPLETED"
            Surface(
                color = if (requestClosed) Color(0xFFFFE3E3) else Color(0xFFDDF5E5),
                shape = RoundedCornerShape(50)
            ) {
                Text(
                    if (requestClosed) "Закрытая заявка" else "Активная заявка",
                    color = if (requestClosed) Color(0xFFB42318) else Color(0xFF147D45),
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.sp,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                )
            }
            if (unreadMessages > 0 && item.optString("status") in listOf("ASSIGNED","CLOSED")) {
                Text("● Новое сообщение · $unreadMessages непрочит.", color = Red, fontWeight = FontWeight.Bold, fontSize = 11.sp)
            }
            Text("Заявка №$requestNumber", color = Blue, fontWeight = FontWeight.Bold, fontSize = 11.sp)
            Text(item.optString("title"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Text(item.optString("category"), color = Blue, fontSize = 12.sp)
            Spacer(Modifier.height(6.dp))
            Text(item.optString("description"), color = Color.DarkGray, fontSize = 13.sp, maxLines = 4)
            Spacer(Modifier.height(6.dp))
            Text("Бюджет: ${item.money("budget_min")} — ${item.money("budget_max")}", color = Navy, fontWeight = FontWeight.Medium, fontSize = 12.sp)
            Text("Регион: ${item.optString("region", "Не указан")}", color = Color.Gray, fontSize = 12.sp)
            val assignedProfessionalDeletedAt = item.optString("assigned_consultant_deleted_at")
            if (role == "CLIENT" && assignedProfessionalDeletedAt.isNotBlank() && assignedProfessionalDeletedAt != "null") {
                Text(
                    "Профиль выбранного специалиста удалён · ${formatTimestamp(assignedProfessionalDeletedAt)}",
                    color = Red,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 11.sp
                )
            }
            if (item.optString("status") == "CANCELLED" && item.optString("cancellation_reason").isNotBlank()) {
                Text("Причина закрытия: ${item.optString("cancellation_reason")}", color = Red, fontSize = 11.sp)
            }
            Spacer(Modifier.height(10.dp))
            if (item.optString("agreement_status") in listOf("ACTIVE", "COMPLETION_PENDING", "COMPLETED")) {
                OutlinedButton(onClick = onDownloadAgreement, modifier = Modifier.fillMaxWidth()) {
                    Text("Скачать согласованный договор")
                }
            }
            if (item.optString("completion_status") == "CONFIRMED") {
                OutlinedButton(onClick = onDownloadAct, modifier = Modifier.fillMaxWidth()) {
                    Text("Скачать акт выполненных услуг")
                }
            }
            if (role == "CLIENT" && item.optString("status") == "OPEN") {
                TextButton(onClick = onDeleteRequest, modifier = Modifier.fillMaxWidth()) {
                    Text("Удалить заявку", color = Red)
                }
            }
            if (role == "CLIENT" && item.optString("status") == "ASSIGNED" &&
                item.optString("agreement_status") in listOf("", "null", "DRAFT", "PENDING_ACCEPTANCE")) {
                OutlinedButton(onClick = onCancelRequest, modifier = Modifier.fillMaxWidth()) {
                    Text("Закрыть заявку — услуга больше не нужна", color = Red)
                }
            }
            if (item.optString("status") in listOf("ASSIGNED","CLOSED")) {
                OutlinedButton(onClick=onTimeline,modifier=Modifier.fillMaxWidth()) { Text("Открыть электронный паспорт дела") }
            }
            val deadline = item.optString("agreement_deadline_at")
            if (deadline.isNotBlank() && deadline != "null" && item.optString("agreement_status") == "ACTIVE") {
                Text(deadlineRemaining(deadline), color = if (deadlineRemaining(deadline) == "Срок истёк") Red else Blue, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                val extensionId = item.optString("pending_extension_id")
                if (extensionId.isNotBlank() && extensionId != "null") {
                    Text("Предлагаемая новая дата: ${formatTimestamp(item.optString("proposed_deadline"))}", color = Navy, fontSize = 11.sp)
                    Text("Причина: ${item.optString("extension_reason")}", color = Color.Gray, fontSize = 11.sp)
                    val currentUserId = if (role == "CLIENT") item.optString("client_id") else item.optString("assigned_consultant_id")
                    if (item.optString("extension_requested_by") != currentUserId) {
                        OutlinedButton(onClick = { onRespondExtension(extensionId,"ACCEPT") }, modifier = Modifier.fillMaxWidth()) { Text("Согласиться с продлением") }
                        TextButton(onClick = { onRespondExtension(extensionId,"REJECT") }, modifier = Modifier.fillMaxWidth()) { Text("Отклонить продление") }
                    } else Text("Ожидается согласие второй стороны.", color = Color.Gray, fontSize = 11.sp)
                } else {
                    OutlinedButton(onClick = onExtend, modifier = Modifier.fillMaxWidth()) { Text("Запросить продление срока") }
                }
            }
            if (role in listOf("CONSULTANT", "ADVOCATE") && item.optString("status") in listOf("ASSIGNED","CLOSED")) {
                Text(if (item.optString("status") == "CLOSED") "Заказ завершён" else "Заказ принят — выполняется", color = Blue, fontWeight = FontWeight.Bold)
                OutlinedButton(onClick = onChat, modifier = Modifier.fillMaxWidth()) { Text(if (unreadMessages > 0) "Открыть чат · $unreadMessages новых" else "Открыть чат с клиентом") }
                OutlinedButton(onClick = onViewDocuments, modifier = Modifier.fillMaxWidth()) { Text("Документы клиента") }
                when (item.optString("agreement_status")) {
                    "PENDING_ACCEPTANCE" -> OutlinedButton(onClick = onAcceptAgreement, modifier = Modifier.fillMaxWidth()) { Text("Согласовать договор") }
                    "ACTIVE" -> Button(onClick = onComplete, modifier = Modifier.fillMaxWidth()) { Text("Завершить выполнение") }
                }
                if (item.optString("completion_status") == "PENDING") {
                    OutlinedButton(onClick = onConfirmCompletion, modifier = Modifier.fillMaxWidth()) { Text("Подтвердить завершение") }
                } else if (item.optString("completion_status") == "CONFIRMED") {
                    OutlinedButton(onClick = onReview, modifier = Modifier.fillMaxWidth()) { Text("Оценить клиента") }
                }
            } else if (role in listOf("CONSULTANT", "ADVOCATE") && item.optString("status") == "CANCELLED") {
                Text(
                    if (item.optString("cancellation_reason").contains("Исполнитель удалил профиль", ignoreCase = true))
                        "Заказ закрыт: исполнитель удалил профиль."
                    else "Заявка закрыта клиентом до согласования договора.",
                    color = Red, fontWeight = FontWeight.Bold, fontSize = 12.sp
                )
            } else if (role in listOf("CONSULTANT", "ADVOCATE")) {
                Button(onClick = onPropose, modifier = Modifier.fillMaxWidth(),
                    enabled = item.optString("status") == "OPEN" && !item.optBoolean("my_proposal")) {
                    Text(if (item.optBoolean("my_proposal")) "Вы уже откликнулись" else "Предложить цену")
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = onOffers, modifier = Modifier.weight(1f)) {
                        Text("Отклики: ${item.optInt("proposals_count")}")
                    }
                    if (item.optString("status") == "ASSIGNED" || item.optString("status") == "CLOSED") {
                        OutlinedButton(onClick = onComplaint, modifier = Modifier.weight(1f)) { Text("Жалоба") }
                    }
                }
                if (item.optString("status") == "ASSIGNED" || item.optString("status") == "CLOSED") {
                    Button(onClick = onChat, modifier = Modifier.fillMaxWidth()) { Text(if (unreadMessages > 0) "Открыть чат · $unreadMessages новых" else "Открыть чат с консультантом") }
                    OutlinedButton(onClick = onViewDocuments, modifier = Modifier.fillMaxWidth()) { Text("Документы консультанта") }
                }
                if (item.optString("status") == "ASSIGNED") {
                    when (item.optString("agreement_status")) {
                        "", "null" -> OutlinedButton(onClick = onCreateAgreement, modifier = Modifier.fillMaxWidth()) { Text("Подготовить договор с консультантом") }
                        "PENDING_ACCEPTANCE" -> OutlinedButton(onClick = onAcceptAgreement, modifier = Modifier.fillMaxWidth()) { Text("Подтвердить условия договора") }
                        "ACTIVE" -> Text("Договор согласован. Юрист приступил к работе.", color = Blue, fontSize = 12.sp)
                    }
                }
                if (item.optString("agreement_status") in listOf("ACTIVE", "COMPLETION_PENDING", "COMPLETED")) {
                    when (item.optString("payment_status")) {
                        "SUCCEEDED" -> Text("✓ Оплата списана и подтверждена Freedom Pay", color = Color(0xFF16804A), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        "PARTIALLY_REFUNDED" -> Text("Подтверждён частичный возврат. Проверьте сумму в истории платежей.", color = Color(0xFFB7791F), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        "REFUNDED" -> Text("Провайдер подтвердил возврат платежа.", color = Color(0xFFB7791F), fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        "PENDING" -> Text("Платёж ожидает подтверждения провайдера. Откройте «Обновить», чтобы проверить статус.", color = Blue, fontSize = 11.sp)
                        else -> {
                            val timing = item.optString("agreement_payment_timing")
                            val canPay = timing == "BEFORE" || (timing == "AFTER" && item.optString("completion_status") in listOf("PENDING", "CONFIRMED"))
                            if (canPay && item.optDouble("agreement_amount", 0.0) > 0.0) {
                                Button(onClick = onPay, modifier = Modifier.fillMaxWidth(), colors = ButtonDefaults.buttonColors(containerColor = Red)) {
                                    Text("Оплатить ${item.money("agreement_amount")} через Freedom Pay")
                                }
                            } else if (timing == "MILESTONE") {
                                Text("Для поэтапной оплаты требуется отдельное согласование каждого платёжного этапа.", color = Color.Gray, fontSize = 11.sp)
                            }
                        }
                    }
                }
                if (item.optString("completion_status") == "PENDING") {
                    OutlinedButton(onClick = onConfirmCompletion, modifier = Modifier.fillMaxWidth()) { Text("Подтвердить завершение") }
                } else if (item.optString("completion_status") == "CONFIRMED") {
                    OutlinedButton(onClick = onReview, modifier = Modifier.fillMaxWidth()) { Text("Оценить консультанта") }
                    OutlinedButton(onClick = onGratitude, modifier = Modifier.fillMaxWidth()) { Text("Поблагодарить консультанта") }
                }
                Text("Статус: ${statusLabel(item.optString("status"))}", color = Color.Gray, fontSize = 11.sp)
            }
        }
    }
}

@Composable
private fun ChambersScreen(
    user: JSONObject,
    chambers: List<JSONObject>,
    complaints: List<JSONObject>,
    gratitudes: List<JSONObject>,
    memberships: List<JSONObject>,
    verificationQueue: List<JSONObject>,
    consultantDirectory: List<JSONObject>,
    onRefresh: () -> Unit,
    onSearchConsultants: (String) -> Unit,
    onInvite: (String) -> Unit,
    onMembershipDecision: (String, String) -> Unit,
    onVerificationDecision: (String, String, String) -> Unit,
    onApplyMembership: (String) -> Unit,
    onLeaveMembership: (String) -> Unit,
    onAcceptInvitation: (String, Boolean) -> Unit,
    onUpdateComplaint: (String) -> Unit,
    onViewConsultantDocuments: (String, String) -> Unit
) {
    val role = user.optString("role")
    val isChamber = role == "CHAMBER"
    val isConsultant = role in listOf("CONSULTANT","ADVOCATE")
    var search by remember { mutableStateOf("") }
    var selectedConsultant by remember { mutableStateOf<JSONObject?>(null) }
    var consultantProfileInfo by remember { mutableStateOf<JSONObject?>(null) }
    var consultantProfileDocs by remember { mutableStateOf(emptyList<JSONObject>()) }
    var consultantProfileLoading by remember { mutableStateOf(false) }
    var chamberChatConsultant by remember { mutableStateOf<JSONObject?>(null) }
    var chamberChatMessages by remember { mutableStateOf(emptyList<JSONObject>()) }
    var chamberChatDraft by remember { mutableStateOf("") }
    var chamberAnnouncements by remember { mutableStateOf(emptyList<JSONObject>()) }
    var announcementTitle by remember { mutableStateOf("") }
    var announcementBody by remember { mutableStateOf("") }
    var announcementStatus by remember { mutableStateOf("") }
    var membershipDues by remember { mutableStateOf<JSONObject?>(null) }
    var leaveMembershipTarget by remember { mutableStateOf<JSONObject?>(null) }
    var chamberInquiries by remember { mutableStateOf(emptyList<JSONObject>()) }
    var selectedPublicChamber by remember { mutableStateOf<JSONObject?>(null) }
    var publicChamberMembers by remember { mutableStateOf(emptyList<JSONObject>()) }
    var publicChamberInquiries by remember { mutableStateOf(emptyList<JSONObject>()) }
    var publicChamberLoading by remember { mutableStateOf(false) }
    var publicInquirySubject by remember { mutableStateOf("") }
    var publicInquiryMessage by remember { mutableStateOf("") }
    var publicInquiryStatus by remember { mutableStateOf("") }
    val chamberChatListState = rememberLazyListState()
    LaunchedEffect(chamberChatMessages.size) {
        if (chamberChatMessages.isNotEmpty()) chamberChatListState.animateScrollToItem(chamberChatMessages.lastIndex)
    }
    val context = LocalContext.current
    fun loadChamberInquiries() {
        if (role != "CHAMBER") return
        ApiClient.call("GET", "/api/chamber/inquiries", onSuccess = {
            chamberInquiries = it.optJSONArray("inquiries").objects()
        }, onError = { announcementStatus = it })
    }

    LaunchedEffect(role, user.optString("id")) {
        if (role == "CHAMBER") {
            ApiClient.call("GET", "/api/chamber/announcements", onSuccess = {
                chamberAnnouncements = it.optJSONArray("announcements").objects()
            }, onError = {})
            loadChamberInquiries()
        }
        if (role in listOf("CONSULTANT", "ADVOCATE")) {
            ApiClient.call("GET", "/api/consultant/chamber-announcements", onSuccess = {
                chamberAnnouncements = it.optJSONArray("announcements").objects()
            }, onError = {})
            ApiClient.call("GET", "/api/consultants/me/membership-dues", onSuccess = {
                membershipDues = it.optJSONObject("dues")
            }, onError = {})
        }
    }
    fun openPublicChamber(chamber: JSONObject) {
        if (chamber.optString("deleted_at").isNotBlank() && chamber.optString("deleted_at") != "null") return
        val chamberId = chamber.optString("id")
        if (chamberId.isBlank()) return
        selectedPublicChamber = chamber
        publicChamberMembers = emptyList()
        publicChamberInquiries = emptyList()
        publicChamberLoading = true
        publicInquirySubject = ""
        publicInquiryMessage = ""
        publicInquiryStatus = ""
        ApiClient.call("GET", "/api/chambers/$chamberId/members", onSuccess = {
            publicChamberMembers = it.optJSONArray("members").objects()
            publicChamberLoading = false
        }, onError = {
            publicInquiryStatus = it
            publicChamberLoading = false
        })
        ApiClient.call("GET", "/api/my/chamber-inquiries?chamberId=$chamberId", onSuccess = {
            publicChamberInquiries = it.optJSONArray("inquiries").objects()
        }, onError = { publicInquiryStatus = it })
    }
    fun openChamberChat(consultantId: String, consultant: JSONObject) {
        chamberChatConsultant = consultant
        chamberChatDraft = ""
        ApiClient.call("GET", "/api/chamber/consultants/$consultantId/messages", onSuccess = {
            chamberChatMessages = it.optJSONArray("messages").objects()
        }, onError = { announcementStatus = it })
    }
    fun openConsultantProfile(consultant: JSONObject) {
        selectedConsultant = consultant
        consultantProfileInfo = null
        consultantProfileDocs = emptyList()
        consultantProfileLoading = true
        val id = consultant.optString("consultant_id").ifBlank { consultant.optString("id") }
        ApiClient.call("GET", "/api/profiles/$id/reputation", onSuccess = {
            consultantProfileInfo = it
            consultantProfileLoading = false
        }, onError = { consultantProfileLoading = false })
        ApiClient.call("GET", "/api/profiles/$id/documents", onSuccess = {
            consultantProfileDocs = it.optJSONArray("documents").objects()
        }, onError = {})
    }
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                when (role) {
                    "CHAMBER" -> "Кабинет палаты юридических консультантов"
                    "CONSULTANT", "ADVOCATE" -> "Палата и членство"
                    else -> "Палаты"
                },
                fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Navy, modifier = Modifier.weight(1f)
            )
            IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить") }
        }
        if (isChamber) {
            LazyColumn(contentPadding = PaddingValues(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    Text("Согласование юридических консультантов", color = Navy, fontWeight = FontWeight.Bold)
                    Text("Палата проверяет сведения консультантов, которые выбрали её при регистрации или подали заявку на вступление.", color = Color.Gray, fontSize = 12.sp)
                }
                if (verificationQueue.isEmpty()) {
                    item { Text("Нет профилей, ожидающих решения палаты.", color = Color.Gray, fontSize = 12.sp) }
                }
                items(verificationQueue, key = { it.optString("id") }) { candidate ->
                    var reviewNote by remember(candidate.optString("id")) { mutableStateOf("") }
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(13.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(candidate.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold)
                            Text("Телефон: " + candidate.optString("phone"), fontSize = 12.sp)
                            Text("Регистрационный номер: " + candidate.optString("registration_number").takeUnless { it.isBlank() || it == "null" }.orEmpty().ifBlank { "не указан" }, fontSize = 12.sp)
                            Text("Регион: " + candidate.optString("region").takeUnless { it.isBlank() || it == "null" }.orEmpty().ifBlank { "не указан" }, fontSize = 12.sp)
                            Text("Стаж: " + candidate.optInt("experience_years") + " лет", fontSize = 12.sp)
                            Text("Удостоверение: " + candidate.optString("service_id_number").takeUnless { it.isBlank() || it == "null" }.orEmpty().ifBlank { "не указано" }, fontSize = 12.sp)
                            Text("Членство: " + statusLabel(candidate.optString("membership_status")), color = Blue, fontSize = 11.sp)
                            OutlinedButton(onClick = { onViewConsultantDocuments(candidate.optString("id"), "Документы консультанта") }, modifier = Modifier.fillMaxWidth()) {
                                Text("Посмотреть документы")
                            }
                            OutlinedTextField(reviewNote, { reviewNote = it }, label = { Text("Комментарий или причина отказа") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                            Button(onClick = { onVerificationDecision(candidate.optString("id"), "VERIFIED", reviewNote) }, modifier = Modifier.fillMaxWidth()) {
                                Text("Подтвердить консультанта")
                            }
                            OutlinedButton(onClick = { onVerificationDecision(candidate.optString("id"), "REJECTED", reviewNote) },
                                enabled = reviewNote.trim().length >= 5, modifier = Modifier.fillMaxWidth()) {
                                Text("Отклонить с указанием причины")
                            }
                            Text("Решение палаты будет направлено консультанту и сохранится в его профиле.", color = Color.Gray, fontSize = 10.sp)
                        }
                    }
                }
                item {
                    Text("Объявление для членов палаты", color = Navy, fontWeight = FontWeight.Bold)
                    OutlinedTextField(announcementTitle, { announcementTitle = it }, label = { Text("Заголовок") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                    OutlinedTextField(announcementBody, { announcementBody = it }, label = { Text("Текст объявления") }, modifier = Modifier.fillMaxWidth(), minLines = 3)
                    Button(onClick = {
                        ApiClient.call("POST", "/api/chamber/announcements",
                            JSONObject().put("title", announcementTitle.trim()).put("body", announcementBody.trim()),
                            onSuccess = { response ->
                                announcementStatus = response.optString("message")
                                announcementTitle = ""; announcementBody = ""
                                ApiClient.call("GET", "/api/chamber/announcements", onSuccess = {
                                    chamberAnnouncements = it.optJSONArray("announcements").objects()
                                }, onError = {})
                            }, onError = { announcementStatus = it })
                    }, enabled = announcementTitle.trim().length >= 3 && announcementBody.trim().length >= 5,
                        modifier = Modifier.fillMaxWidth()) { Text("Опубликовать всем членам") }
                    if (announcementStatus.isNotBlank()) Text(announcementStatus, color = Blue, fontSize = 12.sp)
                    Text("Опубликованные объявления", color = Navy, fontWeight = FontWeight.Bold)
                    if (chamberAnnouncements.isEmpty()) Text("Объявлений пока нет.", color = Color.Gray, fontSize = 12.sp)
                    chamberAnnouncements.forEach { notice ->
                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                            Column(Modifier.fillMaxWidth().padding(10.dp)) {
                                Text(notice.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                                Text(notice.optString("body"), fontSize = 13.sp)
                                Text(notice.optString("created_at"), color = Color.Gray, fontSize = 10.sp)
                            }
                        }
                    }
                }
                item {
                    Text("Поиск юридических консультантов", color = Navy, fontWeight = FontWeight.Bold)
                    OutlinedTextField(
                        value = search, onValueChange = { search = it },
                        label = { Text("ФИО или номер телефона") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                    Button(onClick = { onSearchConsultants(search) }, enabled = search.trim().length >= 2, modifier = Modifier.fillMaxWidth()) {
                        Text("Найти консультанта")
                    }
                }
                if (consultantDirectory.isNotEmpty()) {
                    item { Text("Результаты поиска", color = Navy, fontWeight = FontWeight.Bold) }
                    items(consultantDirectory, key = { it.optString("id") }) { consultant ->
                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                            Column(Modifier.fillMaxWidth().padding(12.dp)) {
                                TextButton(onClick = { openConsultantProfile(consultant) }, contentPadding = PaddingValues(0.dp)) {
                                    Text(consultant.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold)
                                }
                                Text("Найденный специалист. Нажмите на ФИО, чтобы открыть профиль.", color = Color.Gray, fontSize = 11.sp)
                                OutlinedButton(onClick = { onInvite(consultant.optString("id")) }) { Text("Пригласить в палату") }
                            }
                        }
                    }
                }
                item { Text("Заявки на вступление и членство", color = Navy, fontWeight = FontWeight.Bold) }
                if (memberships.isEmpty()) item { Text("Заявок на вступление пока нет.", color = Color.Gray) }
                items(memberships, key = { it.optString("id") }) { membership ->
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp)) {
                            TextButton(onClick = { openConsultantProfile(membership) }, contentPadding = PaddingValues(0.dp)) {
                                Text(membership.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold)
                            }
                            Text("Статус членства: ${statusLabel(membership.optString("status"))}", color = Blue, fontSize = 12.sp)
                            val memberOffice = membership.optString("office_address").takeUnless { it.isBlank() || it == "null" }
                            val memberServiceId = membership.optString("service_id_number").takeUnless { it.isBlank() || it == "null" }
                            Text("Адрес офиса: ${memberOffice ?: "не указан"}", fontSize = 12.sp)
                            Text("Номер служебного удостоверения: ${memberServiceId ?: "не указан"}", fontSize = 12.sp)
                            OutlinedButton(onClick = { openConsultantProfile(membership) }, modifier = Modifier.fillMaxWidth()) { Text("Открыть профиль консультанта") }
                            if (membership.optString("status") == "REQUESTED") {
                                Text("После принятия палата сможет установить сумму и дату оплаты взноса.", color = Color.Gray, fontSize = 11.sp)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = { onMembershipDecision(membership.optString("id"), "ACCEPT") }) { Text("Принять") }
                                    OutlinedButton(onClick = { onMembershipDecision(membership.optString("id"), "REJECT") }) { Text("Отклонить") }
                                }
                            }
                            if (membership.optString("status") == "ACTIVE") {
                                OutlinedButton(onClick = { openChamberChat(user.optString("id"), JSONObject().put("id", user.optString("id")).put("full_name", membership.optString("chamber_name", "Моя палата"))) }, modifier = Modifier.fillMaxWidth()) { Text("Написать в палату") }
                                var duesAmount by remember(membership.optString("id")) { mutableStateOf(membership.optString("dues_amount").takeIf { it != "null" } ?: "") }
                                var dueDate by remember(membership.optString("id")) { mutableStateOf(membership.optString("next_due_date").takeIf { it != "null" } ?: "") }
                                var reportMonths by remember(membership.optString("id")) { mutableStateOf("1") }
                                var performance by remember(membership.optString("id")) { mutableStateOf<JSONObject?>(null) }
                                Text("Членский взнос", color = Navy, fontWeight = FontWeight.Bold)
                                OutlinedTextField(duesAmount, { duesAmount = it }, label = { Text("Сумма взноса, ₸") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                                CalendarDateField(
                                    label = "Следующая дата оплаты",
                                    value = dueDate,
                                    onValueChange = { dueDate = it }
                                )
                                Button(onClick = {
                                    ApiClient.call("PUT", "/api/chamber/memberships/${membership.optString("id")}/dues",
                                        JSONObject().put("amount", duesAmount.toDoubleOrNull()).put("nextDueDate", dueDate.trim()),
                                        onSuccess = { announcementStatus = it.optString("message"); onRefresh() },
                                        onError = { announcementStatus = it })
                                }, enabled = dueDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) && (duesAmount.isBlank() || duesAmount.toDoubleOrNull() != null),
                                    modifier = Modifier.fillMaxWidth()) { Text("Сохранить график оплаты") }
                                Text("Отчёт о работе юриста", color = Navy, fontWeight = FontWeight.Bold)
                                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                    listOf("1","3","6","12").forEach { period ->
                                        FilterChip(selected = reportMonths == period, onClick = { reportMonths = period }, label = { Text("${period} мес.") })
                                    }
                                }
                                OutlinedButton(onClick = {
                                    ApiClient.call("GET", "/api/chamber/consultants/${membership.optString("consultant_id")}/performance?months=$reportMonths",
                                        onSuccess = { performance = it.optJSONObject("report") },
                                        onError = { announcementStatus = it })
                                }, modifier = Modifier.fillMaxWidth()) { Text("Сформировать отчёт") }
                                performance?.let { report ->
                                    Text("Всего услуг: ${report.optInt("total_services")} · Исполнено: ${report.optInt("completed_services")}", color = Blue, fontSize = 12.sp)
                                    Text("В работе: ${report.optInt("in_progress_services")} · Просрочено: ${report.optInt("overdue_services")}", fontSize = 12.sp)
                                    Text("Отменено: ${report.optInt("cancelled_services")} · Спорных: ${report.optInt("disputed_services")}", fontSize = 12.sp)
                                    Text("Доля исполненных: ${report.optDouble("completion_rate")}%", color = Navy, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                    Text("Не исполнено/не завершено: ${report.optInt("non_completed_services")}", color = Color.Gray, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
                item { Text("Благодарности клиентов", color = Navy, fontWeight = FontWeight.Bold) }
                if (gratitudes.isEmpty()) item { Text("Благодарностей пока нет.", color = Color.Gray) }
                items(gratitudes, key = { it.optString("id") }) { gratitude ->
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp)) {
                            Text("Консультант: ${gratitude.optString("consultant_name")}", color = Navy, fontWeight = FontWeight.Bold)
                            Text("Клиент: ${gratitude.optString("client_name")}", color = Color.Gray, fontSize = 12.sp)
                            Text(gratitude.optString("message"), fontSize = 13.sp)
                            Text(gratitude.optString("request_title"), color = Blue, fontSize = 11.sp)
                        }
                    }
                }
                item { Text("Жалобы клиентов", color = Navy, fontWeight = FontWeight.Bold) }
                if (complaints.isEmpty()) item { Text("Новых жалоб нет.", color = Color.Gray) }
                items(complaints, key = { it.optString("id") }) { complaint ->
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp)) {
                            Text(complaint.optString("subject"), fontWeight = FontWeight.Bold, color = Navy)
                            Text("Клиент: ${complaint.optString("client_name")}", color = Color.Gray, fontSize = 12.sp)
                            Text(complaint.optString("description"), fontSize = 13.sp)
                            Text("Статус: ${statusLabel(complaint.optString("status"))}", color = Blue, fontSize = 12.sp)
                            if (complaint.optString("status") == "NEW") {
                                OutlinedButton(onClick = { onUpdateComplaint(complaint.optString("id")) }) { Text("Принять обращение к рассмотрению") }
                            }
                        }
                    }
                }
                item { Text("Обращения клиентов непосредственно в палату", color = Navy, fontWeight = FontWeight.Bold) }
                if (chamberInquiries.isEmpty()) {
                    item { Text("Прямых обращений пока нет.", color = Color.Gray, fontSize = 12.sp) }
                }
                items(chamberInquiries, key = { it.optString("id") }) { inquiry ->
                    var responseText by remember(inquiry.optString("id")) { mutableStateOf("") }
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                            Text(inquiry.optString("subject"), color = Navy, fontWeight = FontWeight.Bold)
                            Text("Клиент: " + inquiry.optString("client_name"), color = Blue, fontSize = 12.sp)
                            Text("Дата: " + formatTimestamp(inquiry.optString("created_at")), color = Color.Gray, fontSize = 10.sp)
                            Text(inquiry.optString("message"), fontSize = 13.sp)
                            Text("Статус: " + statusLabel(inquiry.optString("status")), color = Blue, fontSize = 12.sp)
                            if (inquiry.optString("chamber_response").isNotBlank()) {
                                Divider()
                                Text("Ответ палаты", color = Navy, fontWeight = FontWeight.Bold)
                                Text(inquiry.optString("chamber_response"), fontSize = 13.sp)
                            } else {
                                OutlinedTextField(
                                    value = responseText,
                                    onValueChange = { responseText = it.take(5000) },
                                    label = { Text("Ответ клиенту") },
                                    modifier = Modifier.fillMaxWidth(),
                                    minLines = 2
                                )
                                Button(
                                    onClick = {
                                        ApiClient.call(
                                            "PATCH",
                                            "/api/chamber/inquiries/" + inquiry.optString("id") + "/response",
                                            JSONObject().put("response", responseText.trim()),
                                            onSuccess = {
                                                announcementStatus = it.optString("message")
                                                loadChamberInquiries()
                                            },
                                            onError = { announcementStatus = it }
                                        )
                                    },
                                    enabled = responseText.trim().length >= 10,
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Отправить ответ клиенту") }
                            }
                        }
                    }
                }
            }
        } else if (isConsultant) {
            LazyColumn(contentPadding = PaddingValues(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                item {
                    Text("Объявления палаты", color = Navy, fontWeight = FontWeight.Bold)
                    if (chamberAnnouncements.isEmpty()) Text("Новых объявлений нет.", color = Color.Gray, fontSize = 12.sp)
                    chamberAnnouncements.forEach { notice ->
                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                            Column(Modifier.fillMaxWidth().padding(12.dp)) {
                                Text(notice.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                                if (notice.optString("chamber_name").isNotBlank()) Text(notice.optString("chamber_name"), color = Blue, fontSize = 11.sp)
                                Text(notice.optString("body"), fontSize = 13.sp)
                                Text(notice.optString("created_at"), color = Color.Gray, fontSize = 10.sp)
                            }
                        }
                    }
                }
                item { Text("Моё членство", color = Navy, fontWeight = FontWeight.Bold) }
                item {
                    membershipDues?.let { dues ->
                        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                            Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                Text("Членский взнос · ${dues.optString("chamber_name")}", color = Navy, fontWeight = FontWeight.Bold)
                                Text("Сумма: ${if (dues.isNull("dues_amount")) "не установлена" else dues.optString("dues_amount")+" ₸"}")
                                Text("Дата оплаты: ${dues.optString("next_due_date","не установлена")}")
                                when (dues.optString("payment_status")) {
                                    "OVERDUE" -> Text("Срок оплаты прошёл. Обратитесь в палату.", color = Red, fontWeight = FontWeight.Bold)
                                    "DUE_SOON" -> Text("Скоро наступит срок оплаты членского взноса.", color = Color(0xFFB7791F), fontWeight = FontWeight.Bold)
                                    else -> Text("График оплаты установлен.", color = Blue)
                                }
                                Button(onClick = {
                                    ApiClient.call("POST", "/api/consultants/me/membership-dues/paid", JSONObject(),
                                        onSuccess = { announcementStatus = it.optString("message") },
                                        onError = { announcementStatus = it })
                                }, modifier = Modifier.fillMaxWidth()) { Text("Сообщить палате об оплате") }
                                Text("После уведомления палата проверит поступление платежа.", color = Color.Gray, fontSize = 10.sp)
                            }
                        }
                    }
                }
                if (memberships.isEmpty()) item { Text("Вы ещё не подавали заявки и не получали приглашения.", color = Color.Gray, fontSize = 12.sp) }
                items(memberships, key = { it.optString("id") }) { membership ->
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(12.dp)) {
                            Text(membership.optString("chamber_name"), color = Navy, fontWeight = FontWeight.Bold)
                            Text(membership.optString("region"), color = Color.Gray, fontSize = 12.sp)
                            Text("Статус членства: ${statusLabel(membership.optString("status"))}", color = Blue, fontSize = 12.sp)
                            if (membership.optString("status") == "INVITED") {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = { onAcceptInvitation(membership.optString("id"), true) }) { Text("Принять приглашение") }
                                    OutlinedButton(onClick = { onAcceptInvitation(membership.optString("id"), false) }) { Text("Отклонить") }
                                }
                            }
                            if (membership.optString("status") == "ACTIVE") {
                                OutlinedButton(onClick = { leaveMembershipTarget = membership }, modifier = Modifier.fillMaxWidth()) {
                                    Text("Выйти из этой палаты", color = Red)
                                }
                            }
                        }
                    }
                }
                item { Text("Выберите палату для вступления", color = Navy, fontWeight = FontWeight.Bold) }
                items(chambers, key = { it.optString("id") }) { chamber ->
                    val current = memberships.firstOrNull { it.optString("chamber_id") == chamber.optString("id") }
                    Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                        Column(Modifier.fillMaxWidth().padding(14.dp)) {
                            Text(chamber.optString("name"), color = Navy, fontWeight = FontWeight.Bold)
                            Text(chamber.optString("region"), color = Color.Gray, fontSize = 12.sp)
                            val score = if (chamber.isNull("chamber_rating")) null else chamber.optDouble("chamber_rating")
                            val stars = if (score == null) 0 else ((score / 2.0) + 0.5).toInt().coerceIn(0,5)
                            Text(if (score == null) "Рейтинг: пока нет данных" else String.format(Locale.US, "Рейтинг: %.1f/10", score) + "  " + "★".repeat(stars) + "☆".repeat(5-stars),
                                color = Color(0xFFB7791F), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            Text("Решено жалоб: "+chamber.optInt("resolved_complaints")+" из "+chamber.optInt("closed_complaints"), color = Color.Gray, fontSize = 11.sp)
                            val deletedAt = chamber.optString("deleted_at")
                            if (deletedAt.isNotBlank() && deletedAt != "null") {
                                Text("Профиль палаты удалён · ${formatTimestamp(deletedAt)}", color = Red, fontSize = 11.sp)
                            } else {
                                when (current?.optString("status")) {
                                    "REQUESTED" -> Text("Заявка уже направлена", color = Blue)
                                    "ACTIVE" -> Text("Вы состоите в этой палате", color = Blue)
                                    "INVITED" -> Text("Палата отправила вам приглашение", color = Blue)
                                    else -> OutlinedButton(onClick = { onApplyMembership(chamber.optString("id")) }) { Text("Подать заявку на вступление") }
                                }
                            }
                        }
                    }
                }
                if (chambers.isEmpty()) item { Text("Палаты пока не зарегистрированы.", color = Color.Gray) }
            }
        } else {
            LazyColumn(contentPadding = PaddingValues(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(chambers, key = { it.optString("id") }) { chamber ->
                    Card(
                        modifier = Modifier.fillMaxWidth().then(
                            if (chamber.optString("deleted_at").isNotBlank() && chamber.optString("deleted_at") != "null") Modifier
                            else Modifier.clickable { openPublicChamber(chamber) }
                        ),
                        colors = CardDefaults.cardColors(containerColor = Color.White)
                    ) {
                        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Text(chamber.optString("name"), color = Navy, fontWeight = FontWeight.Bold)
                            Text(chamber.optString("region"), color = Color.Gray, fontSize = 12.sp)
                            val deletedAt = chamber.optString("deleted_at")
                            if (deletedAt.isNotBlank() && deletedAt != "null") {
                                Text("Профиль палаты удалён · ${formatTimestamp(deletedAt)}", color = Red, fontSize = 11.sp)
                            } else {
                                val score = if (chamber.isNull("chamber_rating")) null else chamber.optDouble("chamber_rating")
                                val stars = if (score == null) 0 else ((score / 2.0) + 0.5).toInt().coerceIn(0,5)
                                Text(if (score == null) "Рейтинг: пока нет данных" else String.format(Locale.US, "Рейтинг палаты: %.1f/10", score) + "  " + "★".repeat(stars) + "☆".repeat(5-stars),
                                    color = Color(0xFFB7791F), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                                Text("Члены палаты: "+chamber.optInt("member_count")+" · оценок членов: "+chamber.optInt("member_rating_count"), color = Color.Gray, fontSize = 11.sp)
                                val resolutionRate = if (chamber.isNull("complaint_resolution_rate")) null else chamber.optDouble("complaint_resolution_rate")
                                Text(if (resolutionRate == null) "Завершённых рассмотрений жалоб пока нет" else
                                    "Жалобы: "+chamber.optInt("resolved_complaints")+" решено из "+chamber.optInt("closed_complaints")+" завершённых ("+String.format(Locale.US,"%.1f",resolutionRate)+"%)",
                                    color = Color.Gray, fontSize = 11.sp)
                                OutlinedButton(onClick = { openPublicChamber(chamber) }, modifier = Modifier.fillMaxWidth()) {
                                    Text("Открыть членов палаты и написать обращение")
                                }
                            }
                        }
                    }
                }
                if (chambers.isEmpty()) item { Text("Палаты пока не зарегистрированы.", color = Color.Gray) }
            }
        }
    }
    selectedPublicChamber?.let { chamber ->
        AlertDialog(
            onDismissRequest = { selectedPublicChamber = null },
            title = {
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(chamber.optString("name"), color = Navy, fontWeight = FontWeight.Bold)
                    Text(chamber.optString("region"), color = Color.Gray, fontSize = 11.sp)
                }
            },
            text = {
                Column(
                    Modifier.fillMaxWidth().heightIn(max = 560.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("Члены палаты", color = Navy, fontWeight = FontWeight.Bold)
                    if (publicChamberLoading) LinearProgressIndicator(Modifier.fillMaxWidth())
                    if (!publicChamberLoading && publicChamberMembers.isEmpty()) {
                        Text("Подтверждённые действующие члены палаты не найдены.", color = Color.Gray, fontSize = 12.sp)
                    }
                    publicChamberMembers.forEach { member ->
                        Card(colors = CardDefaults.cardColors(containerColor = Pale), shape = RoundedCornerShape(12.dp)) {
                            Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(member.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold)
                                Text(
                                    if (member.optString("role") == "ADVOCATE") "Адвокат" else "Юридический консультант",
                                    color = Blue, fontSize = 11.sp
                                )
                                Text("Стаж: " + member.optInt("experience_years") + " лет", color = Color.Gray, fontSize = 11.sp)
                                val city = member.optString("city").takeUnless { it.isBlank() || it == "null" }
                                val region = member.optString("region").takeUnless { it.isBlank() || it == "null" }
                                Text("Местонахождение: " + (city ?: region ?: "не указано"), color = Color.Gray, fontSize = 11.sp)
                                val specialties = member.optJSONArray("specialties")
                                if (specialties != null && specialties.length() > 0) {
                                    Text(
                                        "Специализация: " + (0 until specialties.length()).joinToString(", ") { specialties.optString(it) },
                                        color = Color.Gray, fontSize = 11.sp
                                    )
                                }
                                Text(
                                    "Проверка палатой: " + verificationStatusLabel(member.optString("verification_status")),
                                    color = if (member.optString("verification_status") == "VERIFIED") Color(0xFF16804A) else Color(0xFFB7791F),
                                    fontSize = 10.sp
                                )
                            }
                        }
                    }
                    Divider()
                    Text("Обращение в палату", color = Navy, fontWeight = FontWeight.Bold)
                    Text("Ваше обращение будет направлено представителям выбранной палаты, а не отдельному юристу.", color = Color.Gray, fontSize = 11.sp)
                    OutlinedTextField(
                        value = publicInquirySubject,
                        onValueChange = { publicInquirySubject = it.take(180) },
                        label = { Text("Тема обращения") },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = publicInquiryMessage,
                        onValueChange = { publicInquiryMessage = it.take(5000) },
                        label = { Text("Текст обращения") },
                        modifier = Modifier.fillMaxWidth(),
                        minLines = 3
                    )
                    if (publicInquiryStatus.isNotBlank()) {
                        Text(publicInquiryStatus, color = Blue, fontSize = 11.sp)
                    }
                    if (publicChamberInquiries.isNotEmpty()) {
                        Divider()
                        Text("Ваши обращения в эту палату", color = Navy, fontWeight = FontWeight.Bold)
                        publicChamberInquiries.forEach { inquiry ->
                            Card(colors = CardDefaults.cardColors(containerColor = Pale), shape = RoundedCornerShape(12.dp)) {
                                Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(inquiry.optString("subject"), color = Navy, fontWeight = FontWeight.Bold)
                                    Text("Статус: " + statusLabel(inquiry.optString("status")), color = Blue, fontSize = 11.sp)
                                    Text("Отправлено: " + formatTimestamp(inquiry.optString("created_at")), color = Color.Gray, fontSize = 10.sp)
                                    if (inquiry.optString("chamber_response").isNotBlank()) {
                                        Divider()
                                        Text("Ответ палаты", color = Navy, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                        Text(inquiry.optString("chamber_response"), fontSize = 12.sp)
                                        Text("Ответ от: " + formatTimestamp(inquiry.optString("responded_at")), color = Color.Gray, fontSize = 10.sp)
                                    } else {
                                        Text("Ожидается ответ палаты.", color = Color.Gray, fontSize = 11.sp)
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val chamberId = chamber.optString("id")
                        ApiClient.call(
                            "POST",
                            "/api/chambers/$chamberId/inquiries",
                            JSONObject().put("subject", publicInquirySubject.trim()).put("message", publicInquiryMessage.trim()),
                            onSuccess = {
                                publicInquiryStatus = it.optString("message", "Обращение направлено в палату.")
                                publicInquirySubject = ""
                                publicInquiryMessage = ""
                                ApiClient.call("GET", "/api/my/chamber-inquiries?chamberId=$chamberId", onSuccess = {
                                    publicChamberInquiries = it.optJSONArray("inquiries").objects()
                                }, onError = { publicInquiryStatus = it })
                            },
                            onError = { publicInquiryStatus = it }
                        )
                    },
                    enabled = !publicChamberLoading && publicInquirySubject.trim().length >= 3 &&
                        publicInquiryMessage.trim().length >= 10
                ) { Text("Отправить обращение") }
            },
            dismissButton = {
                TextButton(onClick = { selectedPublicChamber = null }) { Text("Закрыть") }
            }
        )
    }
    selectedConsultant?.let { consultant ->
        val consultantId = consultant.optString("consultant_id").ifBlank { consultant.optString("id") }
        val details = consultantProfileInfo
        val profile = details?.optJSONObject("profile")
        val rating = details?.optJSONObject("rating")
        val reviews = details?.optJSONArray("reviews").objects()
        val thanks = details?.optJSONArray("gratitudes").objects()
        val relatedComplaints = complaints.filter { it.optString("respondent_consultant_id") == consultantId }
        AlertDialog(
            onDismissRequest = { selectedConsultant = null; consultantProfileInfo = null },
            title = { Text("Профиль юриста", color = Navy) },
            text = {
                Column(Modifier.fillMaxWidth().heightIn(max = 520.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text(consultant.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                    if (consultantProfileLoading) LinearProgressIndicator(Modifier.fillMaxWidth())
                    Text("Телефон: "+consultant.optString("phone","не указан"))
                    Text("Регион: "+consultant.optString("region","не указан"))
                    Text("Регистрационный номер: "+consultant.optString("registration_number","не указан"))
                    Text("Стаж: "+consultant.optInt("experience_years").toString()+" лет")
                    val specialties = consultant.optJSONArray("specialties")
                    Text("Специализация: "+(specialties?.let { a -> (0 until a.length()).joinToString(", ") { a.optString(it) } } ?: "не указана"))
                    Text("Членство в палате: "+statusLabel(consultant.optString("status",consultant.optString("membership_status","не указано"))))
                    if (profile != null) Text("Статус профиля: "+statusLabel(profile.optString("status","активен")) )
                    Divider()
                    Text("Рейтинг и отзывы", color = Navy, fontWeight = FontWeight.Bold)
                    Text("Средняя оценка: "+(rating?.optString("average") ?: "нет оценок")+"/10 · отзывов: "+(rating?.optInt("count") ?: 0))
                    Text("Жалоб, зарегистрированных палатой: "+(details?.optInt("complaint_count") ?: relatedComplaints.size))
                    Text("Благодарностей: "+(details?.optInt("gratitude_count") ?: thanks.size))
                    reviews.forEach { review ->
                        Text("Оценка: "+review.optInt("rating")+" / 10 · "+review.optString("reviewer_name"), color = Blue, fontSize = 12.sp)
                        if (review.optString("comment").isNotBlank()) Text(review.optString("comment"), fontSize = 12.sp)
                    }
                    if (relatedComplaints.isNotEmpty()) {
                        Divider()
                        Text("Жалобы в этой палате", color = Navy, fontWeight = FontWeight.Bold)
                        relatedComplaints.forEach { complaint ->
                            Text(complaint.optString("subject"), fontWeight = FontWeight.Medium)
                            Text("Статус: "+statusLabel(complaint.optString("status")), color = Blue, fontSize = 11.sp)
                            Text(complaint.optString("description"), fontSize = 12.sp)
                            if (complaint.optString("resolution").isNotBlank()) Text("Решение: "+complaint.optString("resolution"), fontSize = 12.sp)
                        }
                    }
                    if (thanks.isNotEmpty()) {
                        Divider()
                        Text("Благодарности клиентов", color = Navy, fontWeight = FontWeight.Bold)
                        thanks.forEach { Text("«"+it.optString("message")+"»", fontSize = 12.sp) }
                    }
                    if (isChamber && consultant.optString("membership_status", consultant.optString("status")) == "ACTIVE") {
                        OutlinedButton(onClick = { openChamberChat(consultantId, consultant) }, modifier = Modifier.fillMaxWidth()) {
                            Text("Написать юристу")
                        }
                    }
                    Divider()
                    Text("Документы профиля", color = Navy, fontWeight = FontWeight.Bold)
                    if (consultantProfileDocs.isEmpty()) Text("Открытых документов нет.", color = Color.Gray, fontSize = 12.sp)
                    consultantProfileDocs.forEach { doc ->
                        TextButton(onClick = {
                            ApiClient.call("GET", "/api/profile-documents/"+doc.optString("id")+"/url", onSuccess = { response ->
                                val url = response.optString("url")
                                if (url.startsWith("https://")) context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                            }, onError = {})
                        }, contentPadding = PaddingValues(0.dp)) {
                            Text("Открыть: "+doc.optString("document_name"))
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { selectedConsultant = null; consultantProfileInfo = null }) { Text("Закрыть") } }
        )
    }
    leaveMembershipTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { leaveMembershipTarget = null },
            title = { Text("Подтвердите выход из палаты") },
            text = { Text("Вы действительно хотите прекратить членство в палате «${target.optString("chamber_name")}»? После подтверждения членство будет прекращено, но история прежнего членства сохранится. Вы сможете подать заявку в другую палату.") },
            confirmButton = {
                Button(onClick = {
                    onLeaveMembership(target.optString("id"))
                    leaveMembershipTarget = null
                }) { Text("Да, выйти из палаты") }
            },
            dismissButton = { TextButton(onClick = { leaveMembershipTarget = null }) { Text("Отмена") } }
        )
    }
    if (chamberChatConsultant != null) {
        val consultantId = chamberChatConsultant!!.optString("consultant_id").ifBlank { chamberChatConsultant!!.optString("id") }
        AlertDialog(
            onDismissRequest = { chamberChatConsultant = null; chamberChatMessages = emptyList() },
            title = { Text("Чат с юристом") },
            text = {
                Column(modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(chamberChatConsultant!!.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Личная переписка палаты и юриста", color = Color.Gray, fontSize = 11.sp, modifier = Modifier.weight(1f))
                        TextButton(onClick = {
                            ApiClient.call("GET", "/api/chamber/consultants/$consultantId/messages", onSuccess = {
                                chamberChatMessages = it.optJSONArray("messages").objects()
                            }, onError = { announcementStatus = it })
                        }) { Text("Обновить") }
                    }
                    LazyColumn(state = chamberChatListState, modifier = Modifier.weight(1f).heightIn(min = 80.dp, max = 250.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(chamberChatMessages, key = { it.optString("id") }) { message ->
                            val own = message.optString("sender_id") == user.optString("id")
                            WhatsAppMessageBubble(
                                message = message,
                                own = own,
                                senderLabel = if (own) "" else message.optString("sender_name", "Участник")
                            )
                        }
                    }
                    OutlinedTextField(chamberChatDraft, { chamberChatDraft = it }, label = { Text("Сообщение") }, modifier = Modifier.fillMaxWidth(), maxLines = 3)
                }
            },
            confirmButton = {
                Button(onClick = {
                    val body = chamberChatDraft.trim()
                    ApiClient.call("POST", "/api/chamber/consultants/$consultantId/messages", JSONObject().put("body", body),
                        onSuccess = {
                            chamberChatDraft = ""
                            ApiClient.call("GET", "/api/chamber/consultants/$consultantId/messages", onSuccess = {
                                chamberChatMessages = it.optJSONArray("messages").objects()
                            }, onError = {})
                        }, onError = { announcementStatus = it })
                }, enabled = chamberChatDraft.trim().isNotEmpty()) { Text("Отправить") }
            },
            dismissButton = { TextButton(onClick = { chamberChatConsultant = null }) { Text("Закрыть") } }
        )
    }
}
@Composable
private fun ProfileScreen(
    user: JSONObject,
    onSaveConsultant: (JSONObject) -> Unit,
    onUploadMembershipCertificate: (JSONObject) -> Unit,
    onLogout: () -> Unit,
    busy: Boolean,
    onDeleteDocument: (String) -> Unit,
    onDeleteAvatar: () -> Unit,
    onDeleteAccount: (String) -> Unit
) {
    val role = user.optString("role")
    var registration by remember(user) { mutableStateOf(user.optString("registration_number").takeUnless { it == "null" } ?: "") }
    var city by remember(user) { mutableStateOf(user.optString("city").takeUnless { it == "null" } ?: "") }
    var region by remember(user) { mutableStateOf(user.optString("region").takeUnless { it == "null" } ?: "") }
    var experience by remember(user) { mutableStateOf(user.optString("experience_years").takeUnless { it == "null" } ?: "0") }
    var specialties by remember(user) { mutableStateOf(user.optJSONArray("specialties")?.let { arr -> (0 until arr.length()).joinToString(", ") { arr.optString(it) } } ?: "") }
    var bio by remember(user) { mutableStateOf(user.optString("bio").takeUnless { it == "null" }?.take(1200) ?: "") }
    var officeAddress by remember(user) { mutableStateOf(user.optString("office_address").takeUnless { it == "null" } ?: "") }
    var serviceIdNumber by remember(user) { mutableStateOf(user.optString("service_id_number").takeUnless { it == "null" } ?: "") }
    var advocateLicenseNumber by remember(user) { mutableStateOf(user.optString("advocate_license_number").takeUnless { it == "null" } ?: "") }
    var advocateLicenseIssuedAt by remember(user) { mutableStateOf(user.optString("advocate_license_issued_at").takeUnless { it == "null" }?.take(10) ?: "") }
    var publicStatus by remember(user) { mutableStateOf(user.optString("public_status").takeUnless { it == "null" }?.takeIf { it in listOf("AVAILABLE","BUSY","UNAVAILABLE") } ?: "AVAILABLE") }
    var documents by remember { mutableStateOf(emptyList<JSONObject>()) }
    var receivedGratitudes by remember { mutableStateOf(emptyList<JSONObject>()) }
    var ownRating by remember { mutableStateOf<JSONObject?>(null) }
    var ownReviews by remember { mutableStateOf(emptyList<JSONObject>()) }
    val context = LocalContext.current
    LaunchedEffect(user.optString("id"), user.optString("chamber_id")) {
        ApiClient.call("GET", "/api/my/documents", onSuccess = {
            documents = it.optJSONArray("documents").objects()
        }, onError = {})
        if (role in listOf("CLIENT", "CONSULTANT", "ADVOCATE")) {
            ApiClient.call("GET", "/api/profiles/${user.optString("id")}/reputation", onSuccess = {
                ownRating = it.optJSONObject("rating")
                ownReviews = it.optJSONArray("reviews").objects()
                if (role in listOf("CONSULTANT", "ADVOCATE")) receivedGratitudes = it.optJSONArray("gratitudes").objects()
            }, onError = {})
        }
    }
    var uploadStatus by remember { mutableStateOf("") }
    var showDeleteAccount by remember { mutableStateOf(false) }
    var showFinalDeleteConfirmation by remember { mutableStateOf(false) }
    var showLogoutConfirmation by remember { mutableStateOf(false) }
    var deletePassword by remember { mutableStateOf("") }
    var avatarBitmap by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
    var showAvatarPreview by remember { mutableStateOf(false) }
    var statusMenuExpanded by remember { mutableStateOf(false) }
    var professionalProfileExpanded by remember(user.optString("id")) { mutableStateOf(false) }
    var showOwnReviews by remember(user.optString("id")) { mutableStateOf(false) }
    var showReceivedGratitudes by remember(user.optString("id")) { mutableStateOf(false) }
    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            try {
                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                if (mime !in listOf("image/jpeg", "image/png")) {
                    uploadStatus = "Для фотографии выберите JPG или PNG."
                } else {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: byteArrayOf()
                    if (bytes.isEmpty() || bytes.size > 12 * 1024 * 1024) {
                        uploadStatus = "Фото пустое или исходный файл превышает 12 МБ."
                    } else {
                        uploadStatus = "Оптимизируем фотографию…"
                        Thread {
                            try {
                                val encoded = Base64.encodeToString(compressAvatar(bytes), Base64.NO_WRAP)
                                ApiClient.call("POST", "/api/profile/avatar",
                                    JSONObject().put("mimeType", "image/jpeg").put("base64", encoded),
                                    onSuccess = { response ->
                                        uploadStatus = response.optString("message", "Фото профиля сохранено.")
                                        val path = response.optString("avatarPath")
                                        user.put("avatar_url", path)
                                        val url = response.optString("url")
                                        if (url.startsWith("https://")) loadAvatarBitmap(url, path) { bitmap ->
                                            (context as? ComponentActivity)?.runOnUiThread { avatarBitmap = bitmap }
                                        }
                                    },
                                    onError = { uploadStatus = it })
                            } catch (e: Exception) {
                                (context as? ComponentActivity)?.runOnUiThread {
                                    uploadStatus = e.message ?: "Не удалось обработать фотографию."
                                }
                            }
                        }.start()
                    }
                }
            } catch (e: Exception) { uploadStatus = e.message ?: "Не удалось прочитать фотографию." }
        }
    }
    val membershipCertificatePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) try {
            val mime = context.contentResolver.getType(uri)?.lowercase(Locale.ROOT) ?: "application/pdf"
            val normalized = when (mime) { "image/jpg","image/pjpeg" -> "image/jpeg"; else -> mime }
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: byteArrayOf()
            if (normalized !in listOf("application/pdf","image/jpeg","image/png")) uploadStatus = "Выписка должна быть в PDF, JPG или PNG."
            else if (bytes.isEmpty() || bytes.size > 6*1024*1024) uploadStatus = "Файл пустой или превышает 6 МБ."
            else {
                uploadStatus = "Загружаем выписку о членстве…"
                onUploadMembershipCertificate(JSONObject().put("mimeType",normalized).put("base64",Base64.encodeToString(bytes,Base64.NO_WRAP)))
            }
        } catch (e: Exception) { uploadStatus = e.message ?: "Не удалось прочитать выписку." }
    }
    val documentPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) {
            try {
                val originalMime = context.contentResolver.getType(uri) ?: "application/pdf"
                val mime = when (originalMime.lowercase(Locale.ROOT)) {
                    "image/jpg", "image/pjpeg" -> "image/jpeg"
                    else -> originalMime.lowercase(Locale.ROOT)
                }
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: byteArrayOf()
                if (bytes.isEmpty()) {
                    uploadStatus = "Не удалось прочитать выбранный файл."
                } else if (bytes.size > 6 * 1024 * 1024) {
                    uploadStatus = "Размер файла превышает 6 МБ."
                } else if (mime !in listOf("application/pdf","image/jpeg","image/png")) {
                    uploadStatus = "Поддерживаются только PDF, JPG и PNG."
                } else {
                    val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
                    val doc = JSONObject().put("name", uri.lastPathSegment?.substringAfterLast('/') ?: "Документ").put("mimeType", mime).put("base64", encoded)
                    uploadStatus = "Загрузка документа…"
                    ApiClient.call("POST", "/api/profile/documents", JSONObject().put("documents", JSONArray().put(doc)),
                        onSuccess = { response ->
                            uploadStatus = response.optString("message", "Документ прикреплён.")
                            ApiClient.call("GET", "/api/my/documents", onSuccess = { documents = it.optJSONArray("documents").objects() }, onError = { uploadStatus = it })
                        }, onError = { uploadStatus = it })
                }
            } catch (e: Exception) { uploadStatus = e.message ?: "Не удалось открыть выбранный файл." }
        }
    }
    val saveProfessionalProfile: (String) -> Unit = { selectedStatus ->
        val specialtiesArray = JSONArray()
        specialties.split(",").map { it.trim() }.filter { it.isNotBlank() }.forEach { specialtiesArray.put(it) }
        val body = JSONObject()
            .put("registrationNumber", registration)
            .put("city", city)
            .put("region", region)
            .put("experienceYears", experience.toIntOrNull() ?: 0)
            .put("specialties", specialtiesArray)
            .put("bio", bio)
            .put("officeAddress", officeAddress)
            .put("serviceIdNumber", serviceIdNumber)
            .put("publicStatus", selectedStatus)
        onSaveConsultant(body)
    }
    LaunchedEffect(user.optString("avatar_url")) {
        if (user.optString("avatar_url").isNotBlank() && user.optString("avatar_url") != "null") {
            ApiClient.call("GET", "/api/profile/avatar/url", onSuccess = { response ->
                val url = response.optString("url")
                if (url.startsWith("https://")) loadAvatarBitmap(url, user.optString("avatar_url")) { bitmap ->
                    (context as? ComponentActivity)?.runOnUiThread { avatarBitmap = bitmap }
                }
            }, onError = {})
        }
    }

    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("ЛИЧНЫЙ КАБИНЕТ", color = Color.White.copy(alpha = .72f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        Text("Профиль", fontSize = 23.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                        Text(roleLabel(role), color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                    }
                    Box(Modifier.size(46.dp).background(Color.White.copy(alpha = .14f), RoundedCornerShape(14.dp)), contentAlignment = Alignment.Center) {
                        Icon(Icons.Default.Person, contentDescription = null, tint = Color.White, modifier = Modifier.size(27.dp))
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(18.dp)) {
                Column(Modifier.fillMaxWidth().padding(16.dp)) {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        Box(
                            Modifier.size(112.dp)
                                .background(Pale, CircleShape)
                                .then(if (avatarBitmap != null) Modifier.clickable { showAvatarPreview = true } else Modifier),
                            contentAlignment = Alignment.Center
                        ) {
                            if (avatarBitmap != null) {
                                Image(
                                    bitmap = avatarBitmap!!.asImageBitmap(),
                                    contentDescription = "Увеличить фото профиля",
                                    modifier = Modifier.fillMaxSize().clip(CircleShape),
                                    contentScale = ContentScale.Crop
                                )
                            } else {
                                Icon(Icons.Default.Person, contentDescription = "Фото профиля", tint = Blue, modifier = Modifier.size(58.dp))
                            }
                        }
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Text(user.optString("full_name"), fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Navy)
                            Text(user.optString("phone"), color = Color.Gray, fontSize = 12.sp)
                            Text("Роль: " + roleLabel(role), color = Blue, fontSize = 11.sp)
                            if (role in listOf("CLIENT", "CONSULTANT", "ADVOCATE")) {
                                val profileAverage = ownRating?.optDouble("average", 0.0) ?: 0.0
                                val profileReviewCount = ownRating?.optInt("count") ?: 0
                                Surface(
                                    color = Color(0xFFFFF6E5),
                                    shape = RoundedCornerShape(10.dp)
                                ) {
                                    Row(
                                        Modifier.padding(horizontal = 9.dp, vertical = 6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(5.dp)
                                    ) {
                                        Text("★", color = Color(0xFFB7791F), fontSize = 15.sp)
                                        Text(
                                            String.format(Locale.US, "%.1f/10", profileAverage),
                                            color = Navy,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 12.sp
                                        )
                                        Text("· $profileReviewCount оценок", color = Color.Gray, fontSize = 10.sp)
                                    }
                                }
                            }
                            if (role in listOf("CONSULTANT", "ADVOCATE")) {
                                val statusLabel = when (publicStatus) {
                                    "BUSY" -> "Временно занят"
                                    "UNAVAILABLE" -> "Не принимает заказы"
                                    else -> "Доступен для заказов"
                                }
                                val statusColor = when (publicStatus) {
                                    "BUSY" -> Color(0xFFC28A21)
                                    "UNAVAILABLE" -> Red
                                    else -> Color(0xFF16804A)
                                }
                                Box {
                                    Surface(
                                        modifier = Modifier.fillMaxWidth().clickable { statusMenuExpanded = true },
                                        color = statusColor.copy(alpha = .10f),
                                        shape = RoundedCornerShape(12.dp),
                                        border = androidx.compose.foundation.BorderStroke(1.dp, statusColor.copy(alpha = .45f))
                                    ) {
                                        Row(
                                            Modifier.padding(horizontal = 9.dp, vertical = 8.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            Box(Modifier.size(8.dp).background(statusColor, CircleShape))
                                            Text(statusLabel, color = Navy, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                            Text("▾", color = Navy, fontSize = 13.sp)
                                        }
                                    }
                                    DropdownMenu(
                                        expanded = statusMenuExpanded,
                                        onDismissRequest = { statusMenuExpanded = false }
                                    ) {
                                        DropdownMenuItem(
                                            text = { Text("Доступен для заказов") },
                                            onClick = {
                                                statusMenuExpanded = false
                                                publicStatus = "AVAILABLE"
                                                saveProfessionalProfile("AVAILABLE")
                                            }
                                        )
                                        DropdownMenuItem(
                                            text = { Text("Временно занят") },
                                            onClick = {
                                                statusMenuExpanded = false
                                                publicStatus = "BUSY"
                                                saveProfessionalProfile("BUSY")
                                            }
                                        )
                                        DropdownMenuItem(
                                            text = { Text("Не принимаю заказы") },
                                            onClick = {
                                                statusMenuExpanded = false
                                                publicStatus = "UNAVAILABLE"
                                                saveProfessionalProfile("UNAVAILABLE")
                                            }
                                        )
                                    }
                                }
                                Text("Нажмите, чтобы изменить статус", color = Color.Gray, fontSize = 9.sp)
                            }
                        }
                    }
                    OutlinedButton(onClick = { avatarPicker.launch(arrayOf("image/jpeg", "image/png")) }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (avatarBitmap == null) "Добавить фотографию профиля" else "Изменить фотографию профиля")
                    }
                    if (user.optString("avatar_url").isNotBlank() && user.optString("avatar_url") != "null") {
                        TextButton(
                            onClick = {
                                onDeleteAvatar()
                                avatarBitmap = null
                                user.put("avatar_url", JSONObject.NULL)
                                uploadStatus = "Фото профиля удалено."
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Удалить фото профиля", color = Red) }
                    }
                    if (role in listOf("CONSULTANT", "ADVOCATE")) {
                        if (role == "ADVOCATE") {
                            Text("Номер лицензии адвоката: " + advocateLicenseNumber.ifBlank { "не указан" }, color = Navy, fontSize = 12.sp)
                            Text("Дата выдачи лицензии: " + advocateLicenseIssuedAt.ifBlank { "не указана" }, color = Color.Gray, fontSize = 11.sp)
                            Text("Проверка проводится уполномоченной палатой внутри платформы. Государственные реестры не подключаются.", color = Color.Gray, fontSize = 10.sp)
                        }
                        Text("Согласование палатой: ${verificationStatusLabel(user.optString("verification_status", "PENDING"))}", color = if (user.optString("verification_status") == "VERIFIED") Blue else Red, fontSize = 12.sp)
                        Text("Палата: " + user.optString("consultant_chamber_name").takeUnless { it.isNullOrBlank() || it == "null" }.orEmpty().ifBlank { "не выбрана — подайте заявку на вступление в разделе «Палаты»" }, color = Color.Gray, fontSize = 11.sp)
                        val verificationNote = user.optString("verification_note")
                        if (verificationNote.isNotBlank() && verificationNote != "null") Text("Комментарий: $verificationNote", color = Color.Gray, fontSize = 11.sp)
                        Text("Членство в палате: ${statusLabel(user.optString("membership_status", "NONE"))}", color = Blue, fontSize = 12.sp)
                    }
                }
            }
        }
        if (role in listOf("CONSULTANT", "ADVOCATE")) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(18.dp)
                ) {
                    Column(Modifier.fillMaxWidth()) {
                        Row(
                            Modifier.fillMaxWidth().clickable {
                                professionalProfileExpanded = !professionalProfileExpanded
                            }.padding(15.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text("Профессиональный профиль", color = Navy, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                val summary = listOf(
                                    city.takeIf { it.isNotBlank() } ?: region.takeIf { it.isNotBlank() },
                                    if ((experience.toIntOrNull() ?: 0) > 0) "Стаж: $experience лет" else null,
                                    specialties.takeIf { it.isNotBlank() }
                                ).filterNotNull().joinToString(" · ")
                                Text(
                                    if (summary.isBlank()) "Данные скрыты · нажмите, чтобы заполнить профиль"
                                    else if (professionalProfileExpanded) "Редактирование сведений специалиста"
                                    else summary,
                                    color = Color.Gray,
                                    fontSize = 10.sp,
                                    maxLines = 2
                                )
                            }
                            Text(
                                if (professionalProfileExpanded) "Свернуть  ▴" else "Открыть  ▾",
                                color = Blue,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        if (professionalProfileExpanded) {
                            Divider(color = Pale)
                            Column(
                                Modifier.fillMaxWidth().padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(9.dp)
                            ) {
                                OutlinedTextField(registration, { registration = it }, label = { Text("Регистрационный номер") }, modifier = Modifier.fillMaxWidth())
                                CityPickerField(city, { city = it })
                                OutlinedTextField(region, { region = it }, label = { Text("Регион / область") }, modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(experience, { experience = it.filter(Char::isDigit) }, label = { Text("Стаж, лет") }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                                OutlinedTextField(specialties, { specialties = it }, label = { Text("Специализации через запятую") }, modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(bio, { bio = it.take(1200) }, label = { Text("О себе") }, modifier = Modifier.fillMaxWidth().heightIn(max = 132.dp), minLines = 3, maxLines = 5)
                                OutlinedTextField(officeAddress, { officeAddress = it }, label = { Text("Адрес офиса") }, modifier = Modifier.fillMaxWidth())
                                OutlinedTextField(serviceIdNumber, { serviceIdNumber = it }, label = { Text("Номер удостоверения") }, modifier = Modifier.fillMaxWidth())
                                Text("Статус доступности меняется возле фотографии профиля.", color = Color.Gray, fontSize = 10.sp)
                                Button(
                                    onClick = {
                                        saveProfessionalProfile(publicStatus)
                                        professionalProfileExpanded = false
                                    },
                                    enabled = !busy,
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Сохранить профессиональные данные") }
                            }
                        }
                    }
                }
            }
        }
        if (role in listOf("CONSULTANT", "ADVOCATE")) {
            item {
                Text("Выписка о членстве в палате", color = Navy, fontWeight = FontWeight.Bold)
                val membershipDate = user.optString("membership_accepted_at").takeIf { it.isNotBlank() && it != "null" }?.take(10)
                Text(if (membershipDate != null) "Дата приёма в членство: $membershipDate" else "Дата вступления в членство появится после подтверждения палатой.", color = Color.Gray, fontSize = 12.sp)
                val certificateId = user.optString("membership_certificate_document_id")
                if (certificateId.isNotBlank() && certificateId != "null") {
                    Text("Выписка добавлена и отображается в открытой карточке профиля.", color = Blue, fontSize = 12.sp)
                } else {
                    Text("Добавьте выписку, выданную палатой. Она будет отображаться в открытой карточке профиля.", color = Color.Gray, fontSize = 11.sp)
                }
                OutlinedButton(onClick = { membershipCertificatePicker.launch(arrayOf("application/pdf","image/jpeg","image/png")) },
                    enabled = user.optString("membership_status") == "ACTIVE", modifier = Modifier.fillMaxWidth()) {
                    Text(if (certificateId.isNotBlank() && certificateId != "null") "Заменить выписку" else "Прикрепить выписку")
                }
                if (user.optString("membership_status") != "ACTIVE") Text("Сначала палата должна подтвердить ваше членство.", color = Red, fontSize = 11.sp)
            }
        }
        if (role in listOf("CONSULTANT", "ADVOCATE")) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(15.dp)
                ) {
                    Column(Modifier.fillMaxWidth()) {
                        Row(
                            Modifier.fillMaxWidth().clickable { showOwnReviews = !showOwnReviews }.padding(13.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text("Отзывы клиентов", color = Navy, fontWeight = FontWeight.Bold)
                                Text("Оценок: ${ownRating?.optInt("count") ?: 0}", color = Color.Gray, fontSize = 10.sp)
                            }
                            Text(if (showOwnReviews) "Свернуть  ▴" else "Открыть  ▾", color = Blue, fontSize = 11.sp)
                        }
                        if (showOwnReviews) {
                            Divider(color = Pale)
                            Column(
                                Modifier.fillMaxWidth().padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(7.dp)
                            ) {
                                if (ownReviews.isEmpty()) Text("Отзывов пока нет.", color = Color.Gray, fontSize = 12.sp)
                                ownReviews.take(10).forEach { review ->
                                    Text("${review.optInt("rating")}/10 · ${review.optString("reviewer_name")}", color = Blue, fontSize = 12.sp)
                                    if (review.optString("comment").isNotBlank()) Text(review.optString("comment"), color = Color.DarkGray, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    shape = RoundedCornerShape(15.dp)
                ) {
                    Column(Modifier.fillMaxWidth()) {
                        Row(
                            Modifier.fillMaxWidth().clickable { showReceivedGratitudes = !showReceivedGratitudes }.padding(13.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text("Благодарности клиентов", color = Navy, fontWeight = FontWeight.Bold)
                                Text("Получено: ${receivedGratitudes.size}", color = Color.Gray, fontSize = 10.sp)
                            }
                            Text(if (showReceivedGratitudes) "Свернуть  ▴" else "Открыть  ▾", color = Blue, fontSize = 11.sp)
                        }
                        if (showReceivedGratitudes) {
                            Divider(color = Pale)
                            Column(
                                Modifier.fillMaxWidth().padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                if (receivedGratitudes.isEmpty()) Text("Пока нет благодарностей.", color = Color.Gray, fontSize = 12.sp)
                                receivedGratitudes.forEach { gratitude ->
                                    Card(colors = CardDefaults.cardColors(containerColor = Pale), modifier = Modifier.fillMaxWidth()) {
                                        Column(Modifier.fillMaxWidth().padding(12.dp)) {
                                            Text(gratitude.optString("client_name"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                            Text(gratitude.optString("message"), color = Color.DarkGray, fontSize = 13.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        item {
            Text("Документы профиля", color = Navy, fontWeight = FontWeight.Bold)
            if (uploadStatus.isNotBlank()) Text(uploadStatus, color = if (uploadStatus.contains("не удалось", true) || uploadStatus.contains("ошиб", true) || uploadStatus.contains("превыш", true)) Red else Blue, fontSize = 12.sp)
            Text(
                if (role == "CLIENT") "Файлы, добавленные в профиль клиента, доступны только вам. Чтобы передать документ выбранному юристу, отправьте его через чат по принятой заявке."
                else "Добавляйте подтверждающие документы в PDF, JPG или PNG (до 6 МБ каждый). Общедоступные документы специалиста отображаются в его открытой карточке.",
                color = Color.Gray, fontSize = 11.sp
            )
            Button(onClick = { documentPicker.launch(arrayOf("application/pdf","image/jpeg","image/png")) }, modifier = Modifier.fillMaxWidth()) {
                Text("＋ Прикрепить документ")
            }
            if (documents.isEmpty()) Text("Документы пока не прикреплены.", color = Color.Gray, fontSize = 12.sp)
            documents.forEach { doc ->
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(doc.optString("document_name", "Документ").ifBlank { "Документ" }, color = Navy, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                            Text(doc.optString("mime_type"), color = Color.Gray, fontSize = 10.sp)
                        }
                        TextButton(onClick = {
                            ApiClient.call("GET", "/api/profile-documents/" + doc.optString("id") + "/url", onSuccess = { response ->
                                val url = response.optString("url")
                                if (url.startsWith("https://")) context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                            }, onError = {})
                        }) { Text("Открыть") }
                        TextButton(onClick = { onDeleteDocument(doc.optString("id")); documents = documents.filterNot { it.optString("id") == doc.optString("id") } }) { Text("Удалить", color = Red) }
                    }
                }
            }
        }
        item {
            OutlinedButton(onClick = { showDeleteAccount = true }, modifier = Modifier.fillMaxWidth()) { Text("Удалить профиль", color = Red) }
        }
        item {
            OutlinedButton(onClick = { showLogoutConfirmation = true }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Default.Logout, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("Выйти из аккаунта")
            }
        }
    }
    if (showAvatarPreview && avatarBitmap != null) {
        Dialog(
            onDismissRequest = { showAvatarPreview = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(
                Modifier.fillMaxSize()
                    .background(Color.Black.copy(alpha = .94f))
                    .clickable { showAvatarPreview = false },
                contentAlignment = Alignment.Center
            ) {
                Image(
                    bitmap = avatarBitmap!!.asImageBitmap(),
                    contentDescription = "Увеличенное фото профиля",
                    modifier = Modifier.fillMaxWidth(.94f).fillMaxHeight(.82f),
                    contentScale = ContentScale.Fit
                )
                TextButton(
                    onClick = { showAvatarPreview = false },
                    modifier = Modifier.align(Alignment.TopEnd).padding(12.dp)
                ) { Text("Закрыть", color = Color.White) }
            }
        }
    }
    if (showDeleteAccount) {
        AlertDialog(
            onDismissRequest = { showDeleteAccount = false; deletePassword = "" },
            title = { Text("Удаление профиля") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Личные данные, фото, документы, личные переписки и созданные вами заявки будут удалены. В историях других пользователей останется только обезличенная отметка об удалении с датой и временем. Для продолжения введите пароль.")
                    OutlinedTextField(deletePassword, { deletePassword = it }, label = { Text("Ваш пароль") }, visualTransformation = PasswordVisualTransformation(), singleLine = true)
                }
            },
            confirmButton = {
                Button(
                    onClick = { showDeleteAccount = false; showFinalDeleteConfirmation = true },
                    enabled = deletePassword.isNotBlank(),
                    colors = ButtonDefaults.buttonColors(containerColor = Red)
                ) { Text("Продолжить") }
            },
            dismissButton = { TextButton(onClick = { showDeleteAccount = false; deletePassword = "" }) { Text("Отмена") } }
        )
    }
    if (showFinalDeleteConfirmation) {
        AlertDialog(
            onDismissRequest = { showFinalDeleteConfirmation = false; showDeleteAccount = true },
            title = { Text("Вы действительно хотите удалить профиль?") },
            text = { Text("Это действие необратимо. Личные данные, фотографии, документы, переписки и ваши заявки будут удалены. В связанных историях других пользователей останется обезличенная запись «Профиль удалён» с датой и временем. Для подтверждения потребуется пароль.") },
            confirmButton = {
                Button(
                    onClick = {
                        val password = deletePassword
                        showFinalDeleteConfirmation = false
                        deletePassword = ""
                        onDeleteAccount(password)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Red)
                ) { Text("Да, удалить профиль") }
            },
            dismissButton = {
                TextButton(onClick = { showFinalDeleteConfirmation = false; showDeleteAccount = true }) {
                    Text("Нет, вернуться")
                }
            }
        )
    }
    if (showLogoutConfirmation) {
        AlertDialog(
            onDismissRequest = { showLogoutConfirmation = false },
            title = { Text("Подтвердите выход из аккаунта") },
            text = { Text("Вы действительно хотите выйти из профиля «${user.optString("full_name")}»? Для повторной работы потребуется снова войти по номеру телефона и паролю.") },
            confirmButton = {
                Button(
                    onClick = { showLogoutConfirmation = false; onLogout() },
                    colors = ButtonDefaults.buttonColors(containerColor = Navy)
                ) { Text("Да, выйти") }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutConfirmation = false }) { Text("Остаться в аккаунте") }
            }
        )
    }
}


@Composable
private fun ExtensionDialog(request: JSONObject, onDismiss: () -> Unit, onSubmit: (JSONObject) -> Unit) {
    var days by remember { mutableStateOf("3") }
    var reason by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Продление срока услуги") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Текущий срок: "+formatTimestamp(request.optString("agreement_deadline_at")), color = Navy, fontSize = 12.sp)
                OutlinedTextField(days, { days = it.filter(Char::isDigit).take(3) }, label = { Text("Количество дополнительных дней") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                OutlinedTextField(reason, { reason = it }, label = { Text("Причина продления") }, minLines = 3)
                Text("Новая дата будет применена только после согласия второй стороны.", color = Color.Gray, fontSize = 11.sp)
            }
        },
        confirmButton = {
            Button(onClick = {
                onSubmit(JSONObject().put("proposedDeadline", isoDate(days.toLong())).put("reason", reason.trim()))
            }, enabled = (days.toIntOrNull() ?: 0) in 1..365 && reason.trim().length >= 10) { Text("Отправить запрос на продление") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}

@Composable
private fun CreateRequestDialog(onDismiss: () -> Unit, onSubmit: (JSONObject) -> Unit) {
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Гражданское право") }
    var min by remember { mutableStateOf("") }
    var max by remember { mutableStateOf("") }
    var region by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Создание заявки") },
        text = {
            Column(
                Modifier.fillMaxWidth().heightIn(max = 430.dp).imePadding().verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                OutlinedTextField(title, { title = it }, label = { Text("Кратко опишите задачу") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                OutlinedTextField(category, { category = it }, label = { Text("Категория") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                OutlinedTextField(description, { description = it }, label = { Text("Описание задачи (не менее 30 символов)") }, modifier = Modifier.fillMaxWidth(), minLines = 3, maxLines = 5)
                OutlinedTextField(min, { min = it.filter(Char::isDigit) }, label = { Text("Минимальная цена, ₸") }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                OutlinedTextField(max, { max = it.filter(Char::isDigit) }, label = { Text("Максимальная цена, ₸") }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                OutlinedTextField(region, { region = it }, label = { Text("Город/регион") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                Text("Прокрутите форму вверх или вниз, чтобы заполнить все поля. Бюджет можно не указывать.", color = Color.Gray, fontSize = 10.sp)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val body = JSONObject()
                        .put("title", title)
                        .put("description", description)
                        .put("category", category)
                        .put("region", if (region.isBlank()) JSONObject.NULL else region)
                        .put("budgetMin", min.toLongOrNull() ?: JSONObject.NULL)
                        .put("budgetMax", max.toLongOrNull() ?: JSONObject.NULL)
                        .put("serviceFormat", "ANY")
                    onSubmit(body)
                },
                enabled = title.length >= 5 && description.length >= 30 && category.length >= 2
            ) { Text("Опубликовать") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}

@Composable
private fun DirectOrderDialog(
    consultant: JSONObject,
    onDismiss: () -> Unit,
    onSubmit: (JSONObject) -> Unit
) {
    var title by remember(consultant.optString("id")) { mutableStateOf("") }
    var description by remember(consultant.optString("id")) { mutableStateOf("") }
    var category by remember(consultant.optString("id")) { mutableStateOf("") }
    var min by remember(consultant.optString("id")) { mutableStateOf("") }
    var max by remember(consultant.optString("id")) { mutableStateOf("") }
    var region by remember(consultant.optString("id")) {
        mutableStateOf(
            consultant.optString("city").takeUnless { it.isBlank() || it == "null" }
                ?: consultant.optString("region").takeUnless { it.isBlank() || it == "null" }
                ?: ""
        )
    }
    var serviceFormat by remember(consultant.optString("id")) { mutableStateOf("ANY") }
    val professionalTitle = if (consultant.optString("professional_role") == "ADVOCATE") "адвокату" else "юридическому консультанту"

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Прямой заказ специалисту") },
        text = {
            Column(
                Modifier.fillMaxWidth().heightIn(max = 440.dp).imePadding().verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                Text("Вы выбрали ${consultant.optString("full_name")}", color = Navy, fontWeight = FontWeight.Bold)
                Text(
                    "Заказ будет направлен выбранному $professionalTitle и не появится в общем списке открытых заявок.",
                    color = Color.Gray,
                    fontSize = 11.sp
                )
                OutlinedTextField(
                    title, { title = it.take(220) },
                    label = { Text("Кратко опишите задачу") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    category, { category = it.take(100) },
                    label = { Text("Категория права") },
                    placeholder = { Text("Например: семейное право") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                OutlinedTextField(
                    description, { description = it.take(8000) },
                    label = { Text("Описание задачи (не менее 30 символов)") },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 3,
                    maxLines = 5
                )
                OutlinedTextField(
                    min, { min = it.filter(Char::isDigit).take(12) },
                    label = { Text("Минимальный бюджет, ₸") },
                    modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true
                )
                OutlinedTextField(
                    max, { max = it.filter(Char::isDigit).take(12) },
                    label = { Text("Максимальный бюджет, ₸") },
                    modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true
                )
                OutlinedTextField(
                    region, { region = it.take(160) },
                    label = { Text("Город / регион") },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true
                )
                Text("Формат оказания услуги", color = Navy, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = serviceFormat == "ANY", onClick = { serviceFormat = "ANY" }, label = { Text("Любой") })
                    FilterChip(selected = serviceFormat == "ONLINE", onClick = { serviceFormat = "ONLINE" }, label = { Text("Онлайн") })
                    FilterChip(selected = serviceFormat == "OFFLINE", onClick = { serviceFormat = "OFFLINE" }, label = { Text("Офлайн") })
                }
                Text("Бюджет можно не указывать. После отправки заказ появится в разделе «Заявки» у вас и выбранного специалиста.", color = Color.Gray, fontSize = 10.sp)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    val body = JSONObject()
                        .put("title", title.trim())
                        .put("description", description.trim())
                        .put("category", category.trim())
                        .put("region", if (region.isBlank()) JSONObject.NULL else region.trim())
                        .put("budgetMin", min.toLongOrNull() ?: JSONObject.NULL)
                        .put("budgetMax", max.toLongOrNull() ?: JSONObject.NULL)
                        .put("serviceFormat", serviceFormat)
                    onSubmit(body)
                },
                enabled = title.trim().length >= 5 &&
                    description.trim().length >= 30 &&
                    category.trim().length >= 2 &&
                    (min.isBlank() || max.isBlank() || (min.toLongOrNull() ?: Long.MAX_VALUE) <= (max.toLongOrNull() ?: -1L))
            ) { Text("Направить выбранному юристу") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}

@Composable
private fun ProposalDialog(request: JSONObject, onDismiss: () -> Unit, onSubmit: (JSONObject) -> Unit) {
    var price by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Предложение по заявке") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(request.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                OutlinedTextField(price, { price = it.filter(Char::isDigit) }, label = { Text("Ваша цена, ₸") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                OutlinedTextField(message, { message = it }, label = { Text("Опишите, какие работы входят в стоимость") }, minLines = 3)
            }
        },
        confirmButton = {
            Button(onClick = { onSubmit(JSONObject().put("price", price.toLong()).put("message", message)) },
                enabled = price.toLongOrNull() != null && message.trim().length >= 5) { Text("Отправить отклик") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}



@Composable
private fun MessagesScreen(
    conversations: List<JSONObject>,
    onRefresh: () -> Unit,
    onOpen: (JSONObject) -> Unit
) {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("ЛИЧНЫЕ ПЕРЕПИСКИ", color = Color.White.copy(alpha = .7f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text("Сообщения", color = Color.White, fontSize = 23.sp, fontWeight = FontWeight.ExtraBold)
                    Text("Связь с юристами и адвокатами", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                }
                IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Color.White) }
            }
        }
        if (conversations.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.ChatBubbleOutline, contentDescription = null, tint = Blue, modifier = Modifier.size(42.dp))
                    Text("Личных переписок пока нет.", color = Color.Gray)
                    Text("Откройте каталог специалистов и нажмите «Написать».", color = Color.Gray, fontSize = 11.sp)
                }
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                items(conversations, key = { it.optString("id") }) { item ->
                    val unread = item.optInt("unread_count", 0)
                    val roleName = when (item.optString("other_role")) {
                        "ADVOCATE" -> "Адвокат"
                        "CHAMBER" -> "Представитель палаты"
                        "CLIENT" -> "Клиент"
                        else -> "Юридический консультант"
                    }
                    Card(
                        modifier = Modifier.fillMaxWidth().then(
                            if (item.optString("other_deleted_at").isNotBlank() && item.optString("other_deleted_at") != "null") Modifier
                            else Modifier.clickable { onOpen(item) }
                        ),
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White)
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(13.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(11.dp)
                        ) {
                            Box(
                                Modifier.size(48.dp).background(SoftBlue, RoundedCornerShape(50)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Default.Person, contentDescription = null, tint = Blue, modifier = Modifier.size(27.dp))
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(item.optString("other_name", "Специалист"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                Text(
                                    roleName + (item.optString("chamber_name").takeIf { it.isNotBlank() && it != "null" }?.let { " · " + it } ?: ""),
                                    color = Blue,
                                    fontSize = 10.sp
                                )
                                if (item.optString("other_deleted_at").isNotBlank() && item.optString("other_deleted_at") != "null") {
                                    Text("Профиль удалён · ${formatTimestamp(item.optString("other_deleted_at"))}", color = Red, fontSize = 11.sp)
                                }
                                Text(
                                    item.optString("last_message").ifBlank {
                                        if (item.optString("other_deleted_at").isNotBlank() && item.optString("other_deleted_at") != "null") "Переписка закрыта после удаления профиля"
                                        else "Начните переписку"
                                    },
                                    color = Color(0xFF68758A),
                                    fontSize = 12.sp,
                                    maxLines = 1
                                )
                            }
                            if (unread > 0) {
                                Box(
                                    Modifier.size(22.dp).background(Color(0xFF128C4A), RoundedCornerShape(50)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(unread.coerceAtMost(99).toString(), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 10.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfessionalRankingScreen(
    rankings: List<JSONObject>,
    selectedCategory: String,
    methodology: JSONObject?,
    busy: Boolean,
    onRefresh: () -> Unit,
    onSelectCategory: (String) -> Unit
) {
    val areas = listOf(
        "CIVIL" to "Гражданские", "CRIMINAL" to "Уголовные",
        "ADMINISTRATIVE" to "Административные", "FAMILY" to "Семейные",
        "LABOR" to "Трудовые", "BUSINESS" to "Бизнес", "TAX" to "Налоговые",
        "HOUSING" to "Жилищные", "LAND" to "Земельные",
        "ENFORCEMENT" to "Исполнительные", "CONSUMER" to "Потребители", "OTHER" to "Другие"
    )
    var showMethodology by remember { mutableStateOf(false) }
    var expandedIds by remember(selectedCategory) { mutableStateOf(emptySet<String>()) }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(7.dp)
    ) {
        Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(13.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text("ОБЩЕРЕСПУБЛИКАНСКИЙ РЕЙТИНГ", color = Color.White.copy(alpha = .72f), fontSize = 9.sp, fontWeight = FontWeight.Bold)
                    Text("Юристы и адвокаты Казахстана", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                    Text("Рейтинг по правовым направлениям", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
                }
                IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить рейтинг", tint = Color.White) }
            }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            areas.forEach { (id, label) ->
                FilterChip(selected = selectedCategory == id, onClick = { if (selectedCategory != id) onSelectCategory(id) }, label = { Text(label, fontSize = 11.sp) })
            }
        }
        Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(13.dp)) {
            Column {
                Row(Modifier.fillMaxWidth().clickable { showMethodology = !showMethodology }.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Методика расчёта рейтинга", color = Navy, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        Text("Показатели, источники данных и правила подсчёта", color = Color.Gray, fontSize = 10.sp)
                    }
                    Text(if (showMethodology) "Свернуть ▴" else "Подробнее ▾", color = Blue, fontSize = 11.sp)
                }
                if (showMethodology) {
                    Divider(color = Pale)
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        methodology?.optJSONArray("weights").objects().forEach { weight ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(weight.optString("label"), Modifier.weight(1f), color = Color.DarkGray, fontSize = 11.sp)
                                Text("${weight.optInt("weight")}% ", color = Navy, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                            }
                        }
                        Text("В рейтинг попадают специалисты с минимум 3 завершёнными услугами и 3 отзывами. Жалоба снижает оценку только после подтверждения нарушения.", color = Color.Gray, fontSize = 10.sp, lineHeight = 14.sp)
                        Text("Данные относятся к платформе и не являются официальным государственным рейтингом всех специалистов Казахстана.", color = Color.Gray, fontSize = 10.sp, lineHeight = 14.sp)
                    }
                }
            }
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (rankings.isEmpty() && !busy) {
            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                Text("По выбранному направлению пока нет специалистов с достаточными подтверждёнными данными.", color = Color.Gray, fontSize = 12.sp)
            }
        } else {
            LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(bottom = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(rankings, key = { it.optString("id") + ":" + selectedCategory }) { item ->
                    val id = item.optString("id")
                    val expanded = id in expandedIds
                    val roleLabel = if (item.optString("professional_role") == "ADVOCATE") "Адвокат" else "Юридический консультант"
                    val score = item.optDouble("ranking_score", 0.0)
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable {
                            expandedIds = if (expanded) expandedIds - id else expandedIds + id
                        },
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        shape = RoundedCornerShape(15.dp)
                    ) {
                        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(52.dp).background(SoftBlue, CircleShape), contentAlignment = Alignment.Center) {
                                    Text(item.optString("full_name").trim().split(Regex("\\s+")).take(2).mapNotNull { it.firstOrNull()?.toString() }.joinToString("").ifBlank { "Ю" },
                                        color = Navy, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                }
                                Spacer(Modifier.width(11.dp))
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Text(item.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("$roleLabel · ${item.optString("region", "Казахстан")}", color = Color.Gray, fontSize = 10.sp)
                                    Text("★ ${String.format(Locale.US, "%.1f", score)}/100  ·  ${if (item.optBoolean("rankable")) "#${item.optInt("position")}" else "Недостаточно данных"}",
                                        color = Color(0xFF9A6B16), fontWeight = FontWeight.SemiBold, fontSize = 11.sp)
                                }
                                Column(horizontalAlignment = Alignment.End) {
                                    Text(item.optString("phone").takeIf { it.isNotBlank() && it != "null" } ?: "Телефон не указан", color = Blue, fontSize = 10.sp)
                                    Text(if (expanded) "Свернуть ▴" else "Подробнее ▾", color = Blue, fontSize = 10.sp)
                                }
                            }
                            if (expanded) {
                                Divider(color = Pale)
                                if (item.optString("chamber_name").isNotBlank() && item.optString("chamber_name") != "null") Text("Палата: ${item.optString("chamber_name")}", color = Color.DarkGray, fontSize = 11.sp)
                                Text("Завершено услуг: ${item.optInt("completed_services")}", color = Color.DarkGray, fontSize = 11.sp)
                                Text("Положительных отзывов: ${item.optInt("positive_reviews_count")}/${item.optInt("review_count")}", color = Color.DarkGray, fontSize = 11.sp)
                                Text("Средняя оценка: ${String.format(Locale.US, "%.1f", item.optDouble("average_rating"))}/10 · благодарностей: ${item.optInt("gratitude_count")}", color = Color.DarkGray, fontSize = 11.sp)
                                Text("В срок: ${String.format(Locale.US, "%.1f", item.optDouble("on_time_rate"))}% · средний срок: ${String.format(Locale.US, "%.1f", item.optDouble("average_duration_days"))} дн.", color = Color.DarkGray, fontSize = 11.sp)
                                Text("Жалоб: ${item.optInt("complaint_count")} · подтверждённых нарушений: ${item.optInt("confirmed_violation_count")}", color = if (item.optInt("confirmed_violation_count") > 0) Red else Color.Gray, fontSize = 11.sp)
                                if (!item.optBoolean("rankable")) Text("Для места в рейтинге требуется минимум 3 завершённые услуги и 3 отзыва.", color = Color(0xFF986A13), fontSize = 10.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ConsultantDirectoryScreen(
    consultants: List<JSONObject>,
    deletedProfiles: List<JSONObject>,
    currentUserId: String,
    currentUserRole: String,
    onRefresh: () -> Unit,
    onMessage: (JSONObject) -> Unit,
    onOrder: (JSONObject) -> Unit
) {
    var selectedCity by remember { mutableStateOf<String?>(null) }
    val cityGroups = consultants.groupBy { item ->
        item.optString("city").takeUnless { it.isBlank() || it == "null" }
            ?: item.optString("region").takeUnless { it.isBlank() || it == "null" }
            ?: "Город не указан"
    }
    val russianCollator = remember { Collator.getInstance(Locale("ru", "KZ")) }
    val cities = cityGroups.keys.sortedWith { first, second -> russianCollator.compare(first, second) }
    val cityProfessionals = selectedCity?.let { cityGroups[it].orEmpty() }.orEmpty()
    val legalConsultants = cityProfessionals
        .filter { it.optString("professional_role") == "CONSULTANT" }
        .sortedWith { first, second -> russianCollator.compare(first.optString("full_name"), second.optString("full_name")) }
    val advocates = cityProfessionals
        .filter { it.optString("professional_role") == "ADVOCATE" }
        .sortedWith { first, second -> russianCollator.compare(first.optString("full_name"), second.optString("full_name")) }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
            Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("КАТАЛОГ СПЕЦИАЛИСТОВ", color = Color.White.copy(alpha = .7f), fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    Text("Юристы и адвокаты", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
                    Text(
                        selectedCity ?: "Сначала выберите город",
                        color = Color.White.copy(alpha = .82f),
                        fontSize = 11.sp
                    )
                }
                IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Color.White) }
            }
        }
        if (consultants.isEmpty()) {
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Text("Пока нет доступных специалистов.", color = Color.Gray)
                }
                if (deletedProfiles.isNotEmpty()) {
                    LazyColumn(
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        contentPadding = PaddingValues(bottom = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        item { Text("Удалённые профили специалистов", color = Navy, fontWeight = FontWeight.Bold) }
                        items(deletedProfiles, key = { "deleted-" + it.optString("id") }) { deleted ->
                            DeletedProfessionalCard(deleted)
                        }
                    }
                }
            }
        } else if (selectedCity == null) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 0.dp, top = 12.dp, end = 0.dp, bottom = 20.dp),
                verticalArrangement = Arrangement.spacedBy(9.dp)
            ) {
                item {
                    Text("Города Казахстана", color = Navy, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Text("Нажмите на город, чтобы увидеть специалистов. В каждом списке порядок по алфавиту.", color = Color.Gray, fontSize = 11.sp)
                }
                items(cities, key = { it }) { cityName ->
                    val people = cityGroups[cityName].orEmpty()
                    val consultantCount = people.count { it.optString("professional_role") == "CONSULTANT" }
                    val advocateCount = people.count { it.optString("professional_role") == "ADVOCATE" }
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable { selectedCity = cityName },
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        shape = RoundedCornerShape(15.dp)
                    ) {
                        Row(
                            Modifier.fillMaxWidth().padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Home, contentDescription = null, tint = Blue, modifier = Modifier.size(24.dp))
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(cityName, color = Navy, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                Text(
                                    "Юр. консультанты: $consultantCount · Адвокаты: $advocateCount",
                                    color = Color.Gray,
                                    fontSize = 10.sp
                                )
                            }
                            Text(people.size.toString(), color = Blue, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Spacer(Modifier.width(5.dp))
                            Text("›", color = Blue, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
                if (deletedProfiles.isNotEmpty()) {
                    item {
                        Text("Удалённые профили специалистов", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                    items(deletedProfiles, key = { "deleted-" + it.optString("id") }) { deleted ->
                        DeletedProfessionalCard(deleted)
                    }
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                TextButton(onClick = { selectedCity = null }) { Text("‹ Все города", color = Blue) }
                Text(selectedCity!!, color = Navy, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 8.dp, bottom = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(9.dp)
                ) {
                    item {
                        Text("Юридические консультанты (${legalConsultants.size})", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                    if (legalConsultants.isEmpty()) item {
                        Text("В этом городе пока нет юридических консультантов.", color = Color.Gray, fontSize = 11.sp)
                    }
                    items(legalConsultants, key = { "consultant-" + it.optString("id") }) { person ->
                        ConsultantDirectoryCard(person, currentUserId, currentUserRole == "CLIENT", onMessage, onOrder)
                    }
                    item {
                        Text("Адвокаты (${advocates.size})", color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    }
                    if (advocates.isEmpty()) item {
                        Text("В этом городе пока нет адвокатов.", color = Color.Gray, fontSize = 11.sp)
                    }
                    items(advocates, key = { "advocate-" + it.optString("id") }) { person ->
                        ConsultantDirectoryCard(person, currentUserId, currentUserRole == "CLIENT", onMessage, onOrder)
                    }
                }
            }
        }
    }
}

@Composable
private fun DeletedProfessionalCard(profile: JSONObject) {
    val role = if (profile.optString("professional_role") == "ADVOCATE") "Адвокат" else "Юридический консультант"
    Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(14.dp)) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.size(42.dp).background(Pale, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Person, contentDescription = null, tint = Color.Gray)
                }
                Column(Modifier.weight(1f)) {
                    Text("Профиль удалён", color = Navy, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Text(role, color = Color.Gray, fontSize = 10.sp)
                    Text("Удаление: ${formatTimestamp(profile.optString("deleted_at"))}", color = Red, fontSize = 11.sp)
                }
            }
        }
    }
}

@Composable
private fun ConsultantDirectoryCard(
    consultant: JSONObject,
    currentUserId: String,
    canOrder: Boolean,
    onMessage: (JSONObject) -> Unit,
    onOrder: (JSONObject) -> Unit
) {
    var avatar by remember(consultant.optString("id")) { mutableStateOf<android.graphics.Bitmap?>(null) }
    var expanded by remember(consultant.optString("id")) { mutableStateOf(false) }
    var docs by remember(consultant.optString("id")) { mutableStateOf(emptyList<JSONObject>()) }
    var reputation by remember(consultant.optString("id")) { mutableStateOf<JSONObject?>(null) }
    val id = consultant.optString("id")
    val context = LocalContext.current
    LaunchedEffect(id, consultant.optString("avatar_url")) {
        if (consultant.optString("avatar_url").isNotBlank() && consultant.optString("avatar_url") != "null") {
            ApiClient.call("GET", "/api/profiles/$id/avatar/url", onSuccess = { response ->
                val url = response.optString("url")
                if (url.startsWith("https://")) loadAvatarBitmap(url, consultant.optString("avatar_url")) { avatar = it }
            }, onError = {})
        }
    }
    val rating = consultant.optDouble("average_rating", 0.0)
    val stars = ((rating / 2.0) + 0.5).toInt().coerceIn(0,5)
    val professionalRole = consultant.optString("professional_role")
    val professionalTitle = if (professionalRole == "ADVOCATE") "Адвокат" else "Юридический консультант"
    val advocateLicense = consultant.optString("advocate_license_number").takeUnless { it.isBlank() || it == "null" }
    val status = when (consultant.optString("public_status")) {
        "BUSY" -> "Временно занят"
        "UNAVAILABLE" -> "Временно не принимает"
        else -> "Принимает обращения"
    }
    val verificationStatus = consultant.optString("verification_status", "PENDING")
    val chamberName = consultant.optString("chamber_name").takeUnless { it.isBlank() || it == "null" }
    val verificationLabel = when (verificationStatus) {
        "VERIFIED" -> "Профиль подтверждён палатой"
        "REJECTED" -> "Проверка не пройдена"
        else -> "Ожидает подтверждения палатой"
    }
    Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(14.dp)) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (avatar != null) Image(bitmap = avatar!!.asImageBitmap(), contentDescription = "Фото юриста", modifier = Modifier.size(58.dp).background(Pale, RoundedCornerShape(29.dp)), contentScale = ContentScale.Crop)
                else Box(Modifier.size(58.dp).background(Pale, RoundedCornerShape(29.dp)), contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.Person, contentDescription = null, tint = Blue, modifier = Modifier.size(30.dp))
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(consultant.optString("full_name"), color = Navy, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Text(professionalTitle, color = Blue, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    if (professionalRole == "ADVOCATE" && advocateLicense != null) {
                        Text("Лицензия № $advocateLicense", color = Color(0xFF52637B), fontSize = 10.sp)
                    }
                    Text(status, color = if (consultant.optString("public_status") == "UNAVAILABLE") Red else Blue, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    Text(verificationLabel, color = if (verificationStatus == "VERIFIED") Color(0xFF16804A) else Red, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                    Text("Палата: " + (chamberName ?: "не состоит / не указана"), color = Color(0xFF52637B), fontSize = 10.sp, fontWeight = FontWeight.Medium)
                    val cityName = consultant.optString("city").takeUnless { it.isBlank() || it == "null" }
                        ?: consultant.optString("region").takeUnless { it.isBlank() || it == "null" }
                    if (cityName != null) Text(cityName, color = Color.Gray, fontSize = 11.sp)
                    Text(String.format(Locale.US, "%.1f/10", rating) + "  " + "★".repeat(stars) + "☆".repeat(5-stars), color = Color(0xFFB7791F), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Text("Оценок: ${consultant.optInt("review_count")}", color = Color.Gray, fontSize = 10.sp)
                }
            }
            // Эти два поля показываем сразу, а не только в раскрываемой части карточки.
            val office = consultant.optString("office_address").takeUnless { it.isBlank() || it == "null" }
            val serviceId = consultant.optString("service_id_number").takeUnless { it.isBlank() || it == "null" }
            Text("Адрес офиса: ${office ?: "не указан"}", fontSize = 12.sp, color = Color.DarkGray)
            Text("Служебное удостоверение: ${serviceId ?: "не указан"}", fontSize = 12.sp, color = Color.DarkGray)
            if (id != currentUserId) {
                Button(
                    onClick = { onMessage(consultant) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF128C4A))
                ) { Text("Написать специалисту", fontWeight = FontWeight.Bold) }
            }
            if (canOrder && id != currentUserId) {
                val professionalPublicStatus = consultant.optString("public_status")
                    .takeUnless { it.isBlank() || it == "null" } ?: "AVAILABLE"
                val canPlaceOrder = verificationStatus == "VERIFIED" &&
                    professionalPublicStatus == "AVAILABLE"
                Button(
                    onClick = { onOrder(consultant) },
                    enabled = canPlaceOrder,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Red)
                ) {
                    Text(
                        if (canPlaceOrder) "Заказать услугу напрямую"
                        else if (verificationStatus != "VERIFIED") "Заказ после проверки профиля"
                        else "Специалист не принимает заказы",
                        fontWeight = FontWeight.Bold
                    )
                }
                if (!canPlaceOrder) {
                    Text(
                        if (verificationStatus != "VERIFIED") "Палата ещё не подтвердила профиль этого специалиста."
                        else "Специалист временно отключил приём новых заказов.",
                        color = Color.Gray,
                        fontSize = 10.sp
                    )
                }
            }
            OutlinedButton(onClick = {
                expanded = !expanded
                if (expanded && docs.isEmpty()) ApiClient.call("GET", "/api/profiles/$id/documents", onSuccess = {
                    docs = it.optJSONArray("documents").objects()
                }, onError = {})
                if (expanded && reputation == null) ApiClient.call("GET","/api/profiles/$id/reputation",onSuccess={reputation=it.optJSONObject("rating")},onError={})
            }, modifier = Modifier.fillMaxWidth()) { Text(if (expanded) "Скрыть карточку" else "Полная карточка юриста") }
            if (expanded) {
                Divider()
                Text("Контактная информация", color = Navy, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                Text("ФИО: ${consultant.optString("full_name")}", fontSize = 12.sp)
                Text("Мобильный телефон: ${consultant.optString("phone").ifBlank { "не указан" }}", fontSize = 12.sp)
                Text("Адрес офиса: ${office ?: "не указан"}", fontSize = 12.sp)
                Text("Номер служебного удостоверения: ${serviceId ?: "не указан"}", fontSize = 12.sp)
                Text("Регистрационный номер: ${consultant.optString("registration_number").ifBlank { "—" }}", fontSize = 12.sp)
                Text("Палата: ${consultant.optString("chamber_name").ifBlank { "не состоит / не указана" }}", fontSize = 12.sp)
                val memberDate = consultant.optString("membership_accepted_at").takeIf { it.isNotBlank() && it != "null" }?.take(10)
                Text("Дата приёма в членство: ${memberDate ?: "не подтверждена"}", fontSize = 12.sp)
                Text("Стаж: ${consultant.optInt("experience_years")} лет", fontSize = 12.sp)
                val specialties = consultant.optJSONArray("specialties")
                if (specialties != null && specialties.length() > 0) {
                    Text("Специализация: " + (0 until specialties.length()).joinToString(", ") { specialties.optString(it) }, fontSize = 12.sp)
                }
                if (consultant.optString("bio").isNotBlank()) Text("О себе: ${consultant.optString("bio")}", fontSize = 12.sp)
                Text("Показатели качества услуг", color = Navy, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                reputation?.let { rep ->
                    Text("Качество услуги: ${rep.optString("quality_average","—")} / 10",fontSize=11.sp)
                    Text("Соблюдение сроков: ${rep.optString("deadline_average","—")} / 10",fontSize=11.sp)
                    Text("Коммуникация: ${rep.optString("communication_average","—")} / 10",fontSize=11.sp)
                    Text("Соответствие результата договору: ${rep.optString("result_average","—")} / 10",fontSize=11.sp)
                } ?: Text("Показатели качества загрузятся при открытии карточки.",color=Color.Gray,fontSize=10.sp)
                Text("Документы профиля", color = Navy, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                if (docs.isEmpty()) Text("Общедоступные документы пока не добавлены.", color = Color.Gray, fontSize = 11.sp)
                docs.forEach { doc ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(doc.optString("document_name"), fontSize = 11.sp, color = if (doc.optBoolean("is_membership_certificate")) Blue else Color.DarkGray)
                            if (doc.optBoolean("is_membership_certificate")) Text("Выписка о членстве", color = Blue, fontSize = 10.sp)
                        }
                        TextButton(onClick = {
                            ApiClient.call("GET", "/api/profile-documents/${doc.optString("id")}/url", onSuccess = { response ->
                                val url = response.optString("url")
                                if (url.startsWith("https://")) context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                            }, onError = {})
                        }) { Text("Открыть") }
                    }
                }
            }
        }
    }
}

@Composable
private fun ServiceReviewDialog(
    request: JSONObject,
    onDismiss: () -> Unit,
    onSubmit: (Int,String,Int,Int,Int,Int) -> Unit
) {
    var rating by remember { mutableIntStateOf(10) }
    var quality by remember { mutableIntStateOf(10) }
    var deadline by remember { mutableIntStateOf(10) }
    var communication by remember { mutableIntStateOf(10) }
    var resultScore by remember { mutableIntStateOf(10) }
    var comment by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Оценить качество оказанной услуги") },
        text = {
            Column(Modifier.heightIn(max=460.dp).verticalScroll(rememberScrollState()),verticalArrangement = Arrangement.spacedBy(7.dp)) {
                Text(request.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                Text("Общая оценка от 0 до 10 и четыре отдельных показателя качества.", color = Color.Gray, fontSize = 12.sp)
                val stars = ((rating / 2.0) + 0.5).toInt().coerceIn(0,5)
                Text("$rating / 10   " + "★".repeat(stars) + "☆".repeat(5-stars), color = Color(0xFFB7791F), fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Slider(value=rating.toFloat(),onValueChange={rating=it.toInt().coerceIn(0,10)},valueRange=0f..10f,steps=9)
                Text("Качество услуги: $quality",fontWeight=FontWeight.Medium)
                Slider(value=quality.toFloat(),onValueChange={quality=it.toInt().coerceIn(0,10)},valueRange=0f..10f,steps=9)
                Text("Соблюдение сроков: $deadline",fontWeight=FontWeight.Medium)
                Slider(value=deadline.toFloat(),onValueChange={deadline=it.toInt().coerceIn(0,10)},valueRange=0f..10f,steps=9)
                Text("Коммуникация: $communication",fontWeight=FontWeight.Medium)
                Slider(value=communication.toFloat(),onValueChange={communication=it.toInt().coerceIn(0,10)},valueRange=0f..10f,steps=9)
                Text("Соответствие результата договору: $resultScore",fontWeight=FontWeight.Medium)
                Slider(value=resultScore.toFloat(),onValueChange={resultScore=it.toInt().coerceIn(0,10)},valueRange=0f..10f,steps=9)
                OutlinedTextField(comment,{comment=it},label={Text("Комментарий (необязательно)")},minLines=2,maxLines=4)
            }
        },
        confirmButton={Button(onClick={onSubmit(rating,comment.trim(),quality,deadline,communication,resultScore)}){Text("Сохранить оценку")}},
        dismissButton={TextButton(onClick=onDismiss){Text("Отмена")}}
    )
}

@Composable
private fun ProfileDocumentsDialog(
    title: String,
    documents: List<JSONObject>,
    onOpen: (String) -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            if (documents.isEmpty()) {
                Text("Участник пока не прикрепил общедоступные документы.", color = Color.Gray)
            } else {
                LazyColumn(modifier = Modifier.heightIn(max = 360.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(documents, key = { it.optString("id") }) { doc ->
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(doc.optString("document_name"), color = Navy, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                Text(doc.optString("mime_type"), color = Color.Gray, fontSize = 10.sp)
                            }
                            TextButton(onClick = { onOpen(doc.optString("id")) }) { Text("Открыть") }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Закрыть") } }
    )
}

@Composable
private fun AgreementDialog(
    request: JSONObject,
    onDismiss: () -> Unit,
    onSubmit: (JSONObject) -> Unit
) {
    var amount by remember { mutableStateOf("") }
    var paymentMethod by remember { mutableStateOf("BANK_TRANSFER") }
    var paymentTiming by remember { mutableStateOf("AFTER") }
    var startAt by remember { mutableStateOf(isoDate(0).take(10)) }
    var deadlineAt by remember { mutableStateOf(isoDate(7).take(10)) }
    var workList by remember { mutableStateOf("Правовой анализ ситуации\nПодготовка необходимых документов\nКонсультация клиента") }
    var requirements by remember { mutableStateOf("Клиент предоставляет необходимые документы и достоверную информацию по делу.") }
    var additionalTerms by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Договор юридических услуг") },
        text = {
            Column(Modifier.heightIn(max = 520.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(request.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                OutlinedTextField(amount, { amount = it.filter(Char::isDigit) }, label = { Text("Стоимость, ₸") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
                Text("Способ оплаты", color = Navy, fontWeight = FontWeight.Medium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = paymentMethod == "BANK_TRANSFER", onClick = { paymentMethod = "BANK_TRANSFER" }, label = { Text("Перевод") })
                    FilterChip(selected = paymentMethod == "CASH", onClick = { paymentMethod = "CASH" }, label = { Text("Наличные") })
                }
                Text("Срок оплаты", color = Navy, fontWeight = FontWeight.Medium)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = paymentTiming == "BEFORE", onClick = { paymentTiming = "BEFORE" }, label = { Text("До работ") })
                    FilterChip(selected = paymentTiming == "AFTER", onClick = { paymentTiming = "AFTER" }, label = { Text("После") })
                    FilterChip(selected = paymentTiming == "MILESTONE", onClick = { paymentTiming = "MILESTONE" }, label = { Text("Этапами") })
                }
                CalendarDateField("Дата начала", startAt, { startAt = it })
                CalendarDateField("Дата окончания", deadlineAt, { deadlineAt = it })
                OutlinedTextField(workList, { workList = it }, label = { Text("Перечень работ — по строкам") }, minLines = 3)
                OutlinedTextField(requirements, { requirements = it }, label = { Text("Требования клиента") }, minLines = 2)
                OutlinedTextField(additionalTerms, { additionalTerms = it }, label = { Text("Дополнительные условия (необязательно)") }, minLines = 2)
                Text("Договор будет направлен второй стороне. Он вступит в рабочий статус после подтверждения обеими сторонами.", color = Color.Gray, fontSize = 11.sp)
            }
        },
        confirmButton = {
            Button(onClick = {
                val works = JSONArray()
                workList.lines().map { it.trim() }.filter { it.isNotBlank() }.forEach { works.put(it) }
                onSubmit(JSONObject()
                    .put("amount", amount.toLong())
                    .put("paymentMethod", paymentMethod)
                    .put("paymentTiming", paymentTiming)
                    .put("startAt", startAt)
                    .put("deadlineAt", deadlineAt)
                    .put("workList", works)
                    .put("clientRequirements", requirements)
                    .put("additionalTerms", additionalTerms))
            }, enabled = amount.toLongOrNull() != null && workList.lines().any { it.isNotBlank() } &&
                requirements.trim().length >= 10 && startAt.isNotBlank() && deadlineAt.isNotBlank()) { Text("Создать договор") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}

@Composable
private fun GratitudeDialog(
    request: JSONObject,
    onDismiss: () -> Unit,
    onSubmit: (String) -> Unit
) {
    var message by remember { mutableStateOf("Благодарю за качественную юридическую помощь, ответственное отношение и выполненную работу.") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Благодарность юристу") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(request.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                Text("Благодарность будет опубликована отдельно от жалоб и направлена юристу и его палате.", color = Color.Gray, fontSize = 12.sp)
                OutlinedTextField(message, { message = it }, label = { Text("Текст благодарности") }, minLines = 4, maxLines = 6)
            }
        },
        confirmButton = {
            Button(onClick = { onSubmit(message.trim()) }, enabled = message.trim().length >= 5) { Text("Отправить благодарность") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}

@Composable
private fun ComplaintDialog(request: JSONObject, onDismiss: () -> Unit, onSubmit: (JSONObject) -> Unit) {
    var subject by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Обращение в палату") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Обращение будет направлено в палату, к которой относится консультант по вашей заявке.", fontSize = 12.sp, color = Color.Gray)
                OutlinedTextField(subject, { subject = it }, label = { Text("Тема") }, singleLine = true)
                OutlinedTextField(description, { description = it }, label = { Text("Обстоятельства (от 30 символов)") }, minLines = 4)
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSubmit(JSONObject()
                        .put("respondentConsultantId", request.optString("assigned_consultant_id"))
                        .put("requestId", request.optString("id"))
                        .put("subject", subject)
                        .put("description", description))
                },
                enabled = subject.length >= 5 && description.length >= 30 && request.optString("assigned_consultant_id").isNotBlank()
            ) { Text("Направить жалобу") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Отмена") } }
    )
}

@Composable
private fun ProposalsDialog(
    request: JSONObject,
    proposals: List<JSONObject>,
    onDismiss: () -> Unit,
    onAccept: (String) -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Отклики на заявку") },
        text = {
            if (proposals.isEmpty()) {
                Text("Пока нет откликов на заявку.")
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.heightIn(max = 420.dp)) {
                    items(proposals, key = { it.optString("id") }) { proposal ->
                        Column(Modifier.fillMaxWidth().background(Pale, RoundedCornerShape(12.dp)).padding(12.dp)) {
                            Text(proposal.optString("consultant_name", "Юридический консультант"), fontWeight = FontWeight.Bold, color = Navy)
                            Text("${proposal.optString("price")} ₸", color = Blue, fontWeight = FontWeight.Bold)
                            Text(proposal.optString("message"), fontSize = 13.sp)
                            Text("Статус: ${statusLabel(proposal.optString("status"))}", fontSize = 11.sp, color = Color.Gray)
                            if (request.optString("status") == "OPEN" && proposal.optString("status") == "PENDING") {
                                Button(onClick = { onAccept(proposal.optString("id")) }) { Text("Принять предложение") }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Закрыть") } }
    )
}

private fun roleLabel(role: String): String = when (role) {
    "CLIENT" -> "Клиент"
    "CONSULTANT" -> "Юридический консультант"
    "ADVOCATE" -> "Адвокат"
    "CHAMBER" -> "Палата"
    "ADMIN" -> "Администратор"
    else -> role
}


@Composable
private fun ComplaintsScreen(role: String, complaints: List<JSONObject>, onRefresh: () -> Unit, onAccept: (JSONObject) -> Unit, onOpenChat: (JSONObject) -> Unit) {
 var selectedProfile by remember { mutableStateOf<Pair<String,List<JSONObject>>?>(null) }
 val grouped = complaints.groupBy { item -> if (role == "CLIENT") item.optString("consultant_name").ifBlank { "Юридический консультант" } else item.optString("client_name").ifBlank { "Профиль заявителя" } }.toList().sortedBy { it.first.lowercase() }
 Column(Modifier.fillMaxSize().padding(16.dp)) {
  Card(shape = RoundedCornerShape(20.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
   Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 14.dp, bottom = 14.dp), verticalAlignment = Alignment.CenterVertically) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
     Text("ОБРАЩЕНИЯ И КОНТРОЛЬ КАЧЕСТВА", color = Color.White.copy(alpha = .72f), fontSize = 9.sp, fontWeight = FontWeight.Bold)
     Text("Жалобы", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold)
     Text("Материалы доступны уполномоченным участникам", color = Color.White.copy(alpha = .82f), fontSize = 10.sp)
    }
    IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Color.White) }
   }
  }
  Text("Нажмите на имя профиля, чтобы открыть материалы обращения.", color = Color.Gray, fontSize = 11.sp, modifier = Modifier.padding(top = 8.dp))
  if (complaints.isEmpty()) Text("Жалоб пока нет.", color = Color.Gray, modifier = Modifier.padding(top = 12.dp))
  else LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp), contentPadding = PaddingValues(bottom = 20.dp)) {
   items(grouped, key = { it.first }) { (profileName, profileComplaints) -> Card(colors = CardDefaults.cardColors(containerColor = Color.White)) { Column(Modifier.fillMaxWidth().padding(14.dp)) {
    TextButton(onClick = { selectedProfile = profileName to profileComplaints }, contentPadding = PaddingValues(0.dp)) { Text(profileName, color = Navy, fontWeight = FontWeight.Bold) }
    Text("Жалоб: ${profileComplaints.size}", color = Color.Gray, fontSize = 11.sp)
   } } }
  }
 }
 selectedProfile?.let { (profileName, profileComplaints) -> AlertDialog(
  onDismissRequest = { selectedProfile = null }, title = { Text(profileName, color = Navy, fontWeight = FontWeight.Bold) },
  text = { LazyColumn(modifier = Modifier.heightIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
   items(profileComplaints, key = { it.optString("id") }) { item -> Card(colors = CardDefaults.cardColors(containerColor = Pale)) { Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
    Text(item.optString("subject"), color = Navy, fontWeight = FontWeight.Bold)
    if (item.optString("client_name").isNotBlank()) Text("Заявитель: " + item.optString("client_name"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_name").isNotBlank()) Text("Консультант: " + item.optString("consultant_name"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("chamber_name").isNotBlank()) Text("Палата: " + item.optString("chamber_name"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("client_phone").isNotBlank()) Text("Телефон заявителя: " + item.optString("client_phone"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_phone").isNotBlank()) Text("Телефон консультанта: "  + item.optString("consultant_phone"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_office_address").isNotBlank()) Text("Адрес офиса: " + item.optString("consultant_office_address"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_service_id").isNotBlank()) Text("Удостоверение: "  + item.optString("consultant_service_id"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_registration_number").isNotBlank()) Text("Регистрационный номер: " + item.optString("consultant_registration_number"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_region").isNotBlank()) Text("Регион: " + item.optString("consultant_region"), fontSize = 11.sp, color = Color.Gray)
    if (item.optString("consultant_experience_years").isNotBlank()) Text("Стаж работы: "  + item.optString("consultant_experience_years") + " лет", fontSize = 11.sp, color = Color.Gray)
    Text(item.optString("description"), fontSize = 13.sp)
    Text("Дата подачи: " + formatTimestamp(item.optString("created_at")), color = Color.Gray, fontSize = 10.sp)
    Text("Статус: " + statusLabel(item.optString("status")), color = Blue, fontSize = 12.sp)
    if (item.optString("resolution").isNotBlank()) Text("Решение: " + item.optString("resolution"), fontSize = 12.sp)
    if (role == "CHAMBER" && item.optString("status") == "NEW") Button(onClick = { onAccept(item) }, modifier = Modifier.fillMaxWidth()) { Text("Принять обращение к рассмотрению") }
    else if (item.optString("status") != "NEW") OutlinedButton(onClick = { onOpenChat(item) }, modifier = Modifier.fillMaxWidth()) { Text("Открыть чат рассмотрения") }
    else Text("Чат откроется после принятия жалобы палатой.", color = Color.Gray, fontSize = 11.sp)
   } } }
  } }, confirmButton = { TextButton(onClick = { selectedProfile = null }) { Text("Закрыть") } })
 }
}
@Composable
private fun ComplaintChatDialog(
    complaint: JSONObject,
    user: JSONObject,
    messages: List<JSONObject>,
    onRefresh: () -> Unit,
    onSend: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var draft by remember { mutableStateOf("") }
    val messageListState = rememberLazyListState()
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) messageListState.animateScrollToItem(messages.lastIndex) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Обсуждение жалобы") },
        text = {
            Column(modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(complaint.optString("subject"), color = Navy, fontWeight = FontWeight.Bold)
                Text("Общий чат клиента, юридического консультанта и палаты", color = Color.Gray, fontSize = 11.sp)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Статус: "+statusLabel(complaint.optString("status")), modifier = Modifier.weight(1f), color = Blue, fontSize = 11.sp)
                    TextButton(onClick = onRefresh) { Text("Обновить") }
                }
                LazyColumn(state = messageListState, modifier = Modifier.weight(1f).heightIn(min = 80.dp, max = 250.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(messages, key = { it.optString("id") }) { message ->
                        val own = message.optString("sender_id") == user.optString("id")
                        val roleName = when (message.optString("sender_role")) {
                            "CLIENT" -> "Заявитель"
                            "CONSULTANT", "ADVOCATE" -> "Юридический консультант"
                            "CHAMBER" -> "Представитель палаты"
                            else -> message.optString("sender_name", "Участник")
                        }
                        WhatsAppMessageBubble(
                            message = message,
                            own = own,
                            senderLabel = roleName + " · " + message.optString("sender_name")
                        )
                    }
                }
                OutlinedTextField(value = draft, onValueChange = { draft = it }, label = { Text("Сообщение") }, modifier = Modifier.fillMaxWidth(), maxLines = 3)
            }
        },
        confirmButton = {
            Button(onClick = { onSend(draft.trim()); draft = "" }, enabled = draft.trim().isNotEmpty()) { Text("Отправить") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Закрыть") } }
    )
}

@Composable
private fun ChatDialog(
    request: JSONObject,
    user: JSONObject,
    messages: List<JSONObject>,
    onRefresh: () -> Unit,
    onSend: (String) -> Unit,
    onAttach: (String,String,String) -> Unit,
    onDeleteAttachment: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var draft by remember { mutableStateOf("") }
    val messageListState = rememberLazyListState()
    LaunchedEffect(messages.size) { if (messages.isNotEmpty()) messageListState.animateScrollToItem(messages.lastIndex) }
    val context = LocalContext.current
    val attachmentPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) try {
            val mime = context.contentResolver.getType(uri)?.lowercase(Locale.ROOT) ?: "application/pdf"
            val normalized = when (mime) { "image/jpg","image/pjpeg" -> "image/jpeg"; else -> mime }
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: byteArrayOf()
            if (normalized !in listOf("application/pdf","image/jpeg","image/png")) {
                android.widget.Toast.makeText(context,"Поддерживаются файлы PDF, JPG и PNG.",android.widget.Toast.LENGTH_LONG).show()
            } else if (bytes.isEmpty() || bytes.size > 6*1024*1024) {
                android.widget.Toast.makeText(context,"Файл пустой или превышает допустимый размер 6 МБ.",android.widget.Toast.LENGTH_LONG).show()
            } else {
                onAttach(uri.lastPathSegment?.substringAfterLast('/') ?: "Вложение",normalized,Base64.encodeToString(bytes,Base64.NO_WRAP))
            }
        } catch (_: Exception) {
            android.widget.Toast.makeText(context,"Не удалось открыть выбранный файл.",android.widget.Toast.LENGTH_LONG).show()
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(24.dp),
        containerColor = Color.White,
        tonalElevation = 8.dp,
        title = {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("Переписка", color = Navy, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
                Text("Заң Қызметі · чат по заказу", color = Blue, fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
            }
        },
        text = {
            Column(modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(request.optString("title"), color = Navy, fontWeight = FontWeight.Bold)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Переписка клиента и юридического консультанта", modifier = Modifier.weight(1f), color = Color.Gray, fontSize = 11.sp)
                    TextButton(onClick = onRefresh) { Text("Обновить") }
                }
                LazyColumn(state = messageListState, modifier = Modifier.weight(1f).heightIn(min = 80.dp, max = 240.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(messages, key = { it.optString("id") }) { message ->
                        val own = message.optString("sender_id") == user.optString("id")
                        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            WhatsAppMessageBubble(
                                message = message,
                                own = own,
                                senderLabel = if (own) "" else message.optString("sender_name", "Участник")
                            )
                            if (message.optString("attachment_url").startsWith("https://")) {
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = if (own) Arrangement.End else Arrangement.Start
                                ) {
                                    TextButton(onClick = { context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(message.optString("attachment_url")))) }) {
                                        Text("Открыть файл: " + message.optString("attachment_name"))
                                    }
                                    if (own) TextButton(onClick = { onDeleteAttachment(message.optString("attachment_id")) }) { Text("Удалить", color = Red) }
                                }
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = draft, onValueChange = { draft = it },
                    label = { Text("Написать сообщение…") },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(16.dp), maxLines = 3,
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Blue, focusedLabelColor = Blue)
                )
                OutlinedButton(
                    onClick = { attachmentPicker.launch(arrayOf("application/pdf","image/jpeg","image/png")) },
                    modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)
                ) { Text("＋ Прикрепить документ или фото") }
            }
        },
        confirmButton = {
            Button(onClick = { onSend(draft.trim()); draft = "" }, enabled = draft.trim().isNotEmpty()) { Text("Отправить") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Закрыть") } }
    )
}

@Composable
private fun WhatsAppMessageBubble(
    message: JSONObject,
    own: Boolean,
    senderLabel: String = ""
) {
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = if (own) Arrangement.End else Arrangement.Start
    ) {
        Column(
            Modifier.fillMaxWidth(.86f)
                .background(
                    if (own) Color(0xFFD9FDD3) else Color.White,
                    RoundedCornerShape(16.dp)
                )
                .padding(horizontal = 12.dp, vertical = 8.dp)
        ) {
            if (!own && senderLabel.isNotBlank()) {
                Text(senderLabel, color = Blue, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            }
            Text(message.optString("body"), color = Color(0xFF202C33), fontSize = 13.sp)
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    formatTimestamp(message.optString("created_at")).substringAfterLast(" "),
                    color = Color(0xFF667781),
                    fontSize = 9.sp
                )
                if (own) {
                    Spacer(Modifier.width(4.dp))
                    Text(
                        if (message.optString("read_at").isNotBlank() && message.optString("read_at") != "null") "✓✓" else "✓",
                        color = Color(0xFF128C7E),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}

@Composable
private fun DirectChatDialog(
    conversation: JSONObject,
    user: JSONObject,
    messages: List<JSONObject>,
    onRefresh: () -> Unit,
    onSend: (String) -> Unit,
    onAttach: (String,String,String) -> Unit,
    onDeleteAttachment: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var draft by remember(conversation.optString("id")) { mutableStateOf("") }
    val context = LocalContext.current
    val messageListState = rememberLazyListState()
    val attachmentPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) try {
            val mime = context.contentResolver.getType(uri)?.lowercase(Locale.ROOT) ?: "application/pdf"
            val normalized = when (mime) {
                "image/jpg", "image/pjpeg" -> "image/jpeg"
                else -> mime
            }
            val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: byteArrayOf()
            if (normalized !in listOf("application/pdf", "image/jpeg", "image/png")) {
                android.widget.Toast.makeText(context, "Поддерживаются файлы PDF, JPG и PNG.", android.widget.Toast.LENGTH_LONG).show()
            } else if (bytes.isEmpty() || bytes.size > 6 * 1024 * 1024) {
                android.widget.Toast.makeText(context, "Файл пустой или превышает допустимый размер 6 МБ.", android.widget.Toast.LENGTH_LONG).show()
            } else {
                onAttach(uri.lastPathSegment?.substringAfterLast('/') ?: "Вложение", normalized, Base64.encodeToString(bytes, Base64.NO_WRAP))
            }
        } catch (_: Exception) {
            android.widget.Toast.makeText(context, "Не удалось открыть выбранный файл.", android.widget.Toast.LENGTH_LONG).show()
        }
    }
    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) messageListState.animateScrollToItem(messages.lastIndex)
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(22.dp),
        containerColor = Color.White,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(conversation.optString("other_name", "Переписка"), color = Navy, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                    Text(
                        when (conversation.optString("other_role")) {
                            "ADVOCATE" -> "Адвокат"
                            else -> "Юридический консультант"
                        } + (conversation.optString("chamber_name").takeIf { it.isNotBlank() && it != "null" }?.let { " · " + it } ?: ""),
                        color = Blue, fontSize = 10.sp
                    )
                }
                IconButton(onClick = onRefresh) { Icon(Icons.Default.Refresh, contentDescription = "Обновить", tint = Blue) }
            }
        },
        text = {
            Column(
                Modifier.fillMaxWidth().heightIn(max = 500.dp).imePadding(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    Modifier.fillMaxWidth().weight(1f),
                    color = Color(0xFFECE5DD),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    LazyColumn(
                        state = messageListState,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 150.dp, max = 330.dp).padding(8.dp),
                        verticalArrangement = Arrangement.spacedBy(7.dp)
                    ) {
                        items(messages, key = { it.optString("id") }) { message ->
                            val own = message.optString("sender_id") == user.optString("id")
                            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                WhatsAppMessageBubble(message = message, own = own)
                                if (message.optString("attachment_url").startsWith("https://")) {
                                    Row(
                                        Modifier.fillMaxWidth(),
                                        horizontalArrangement = if (own) Arrangement.End else Arrangement.Start,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        TextButton(
                                            onClick = {
                                                try { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(message.optString("attachment_url")))) }
                                                catch (_: Exception) { }
                                            },
                                            contentPadding = PaddingValues(horizontal = 5.dp, vertical = 0.dp)
                                        ) {
                                            Text("Открыть файл: " + message.optString("attachment_name"), fontSize = 11.sp)
                                        }
                                        if (own) {
                                            TextButton(
                                                onClick = { onDeleteAttachment(message.optString("attachment_id")) },
                                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp)
                                            ) { Text("Удалить", color = Red, fontSize = 10.sp) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    OutlinedButton(
                        onClick = { attachmentPicker.launch(arrayOf("application/pdf", "image/jpeg", "image/png")) },
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 12.dp),
                        shape = RoundedCornerShape(50.dp)
                    ) { Text("＋ Файл", fontSize = 11.sp) }
                    OutlinedTextField(
                        value = draft, onValueChange = { draft = it },
                        placeholder = { Text("Сообщение…") },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(22.dp),
                        maxLines = 3,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = Color(0xFF128C7E),
                            focusedLabelColor = Color(0xFF128C7E)
                        )
                    )
                    Button(
                        onClick = {
                            val value = draft.trim()
                            if (value.isNotEmpty()) { onSend(value); draft = "" }
                        },
                        enabled = draft.trim().isNotEmpty(),
                        shape = RoundedCornerShape(50.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF128C4A)),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp)
                    ) { Text("➤", fontSize = 18.sp, color = Color.White) }
                }
                Text("PDF, JPG или PNG · до 6 МБ. Файлы видны только участникам этой переписки.", color = Color.Gray, fontSize = 9.sp)
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Закрыть") } }
    )
}