package kz.zanqyzmeti.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Navy = Color(0xFF17365D)
private val Blue = Color(0xFF2874B2)
private val Pale = Color(0xFFF3F6FA)
private val Red = Color(0xFFC43D45)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { ZanQyzmetiApp() }
    }
}

@Composable
fun ZanQyzmetiApp() {
    var tab by remember { mutableStateOf("Главная") }
    var role by remember { mutableStateOf("Клиент") }
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = Navy,
            secondary = Blue,
            background = Pale,
            surface = Color.White
        )
    ) {
        Scaffold(
            containerColor = Pale,
            bottomBar = {
                NavigationBar(containerColor = Color.White) {
                    listOf("Главная", "Заявки", "Палаты", "Профиль").forEach { item ->
                        NavigationBarItem(
                            selected = tab == item,
                            onClick = { tab = item },
                            icon = {
                                Icon(
                                    when (item) {
                                        "Заявки" -> Icons.Default.Assignment
                                        "Палаты" -> Icons.Default.AccountBalance
                                        "Профиль" -> Icons.Default.Person
                                        else -> Icons.Default.Home
                                    },
                                    contentDescription = item
                                )
                            },
                            label = { Text(item) }
                        )
                    }
                }
            }
        ) { padding ->
            Column(Modifier.padding(padding).fillMaxSize()) {
                Header()
                when (tab) {
                    "Заявки" -> RequestsScreen(role)
                    "Палаты" -> ChambersScreen()
                    "Профиль" -> ProfileScreen(role) { role = it }
                    else -> HomeScreen(role) { tab = it }
                }
            }
        }
    }
}

@Composable
private fun Header() {
    Row(
        Modifier.fillMaxWidth().background(Navy).padding(horizontal = 20.dp, vertical = 18.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(Modifier.weight(1f)) {
            Text("ЗАҢ ҚЫЗМЕТІ", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
            Text("Юридические услуги — просто и понятно", color = Color.White.copy(alpha = .82f), fontSize = 11.sp)
        }
        Icon(Icons.Default.Gavel, contentDescription = null, tint = Color.White, modifier = Modifier.size(30.dp))
    }
}

@Composable
private fun HomeScreen(role: String, open: (String) -> Unit) {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item {
            Text("Здравствуйте!", fontSize = 25.sp, fontWeight = FontWeight.Bold, color = Navy)
            Text("Найдите специалиста или разместите свою заявку.", color = Color.DarkGray)
        }
        item {
            Card(shape = RoundedCornerShape(18.dp), colors = CardDefaults.cardColors(containerColor = Navy)) {
                Column(Modifier.fillMaxWidth().padding(18.dp)) {
                    Text("Юридическая помощь на ваших условиях", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(8.dp))
                    Text("Опишите задачу и предложите стоимость. Юристы смогут откликнуться.", color = Color.White.copy(alpha = .9f))
                    Spacer(Modifier.height(14.dp))
                    Button(onClick = { open("Заявки") }, colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Navy)) {
                        Text("Посмотреть заявки")
                    }
                }
            }
        }
        item { Text("Выберите направление", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Navy) }
        items(listOf("Гражданские споры", "Семейное право", "Бизнес и договоры", "Трудовые вопросы", "Административные дела")) { service ->
            Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(14.dp)) {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.Gavel, contentDescription = null, tint = Blue)
                    Spacer(Modifier.width(12.dp))
                    Text(service, modifier = Modifier.weight(1f), fontWeight = FontWeight.Medium)
                    Icon(Icons.Default.ChevronRight, contentDescription = null)
                }
            }
        }
        item {
            Text("Текущая роль: $role", color = Color.Gray, fontSize = 12.sp)
        }
    }
}

@Composable
private fun RequestsScreen(role: String) {
    val requests = listOf(
        Triple("Подготовка искового заявления", "Гражданское право · Астана", "от 25 000 ₸"),
        Triple("Консультация по трудовому спору", "Трудовое право · Онлайн", "от 10 000 ₸"),
        Triple("Проверка договора для ИП", "Бизнес · Астана", "от 15 000 ₸")
    )
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("Заявки", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Navy)
        Text(if (role == "Клиент") "Ваши обращения и предложения специалистов" else "Доступные обращения клиентов", color = Color.Gray)
        Spacer(Modifier.height(12.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(requests) { request ->
                Card(colors = CardDefaults.cardColors(containerColor = Color.White), shape = RoundedCornerShape(16.dp)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp)) {
                        Text(request.first, fontWeight = FontWeight.Bold, color = Navy, fontSize = 16.sp)
                        Text(request.second, color = Color.Gray, fontSize = 13.sp)
                        Spacer(Modifier.height(8.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(request.third, color = Blue, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            OutlinedButton(onClick = { }) { Text(if (role == "Клиент") "Подробнее" else "Откликнуться") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ChambersScreen() {
    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Text("Палаты юридических консультантов", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Navy)
        Text("Демонстрационный раздел. Сведения пока не загружаются из государственного реестра.", color = Color.Gray, fontSize = 13.sp)
        Spacer(Modifier.height(14.dp))
        listOf("Палата «Надёжный Защитник»", "Региональная палата юридических консультантов", "Палата профессиональных консультантов").forEachIndexed { index, name ->
            Card(Modifier.fillMaxWidth().padding(bottom = 10.dp), colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.AccountBalance, contentDescription = null, tint = Blue, modifier = Modifier.size(30.dp))
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(name, fontWeight = FontWeight.Bold, color = Navy)
                        Text(if (index == 0) "Демонстрационная карточка" else "Пример записи — не официальные данные", color = Color.Gray, fontSize = 11.sp)
                    }
                    Icon(Icons.Default.ChevronRight, contentDescription = null)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text("Проверка статуса палаты должна выполняться через подтверждённый официальный источник после согласования интеграции.", fontSize = 12.sp, color = Color.DarkGray)
    }
}

@Composable
private fun ProfileScreen(role: String, onRoleChange: (String) -> Unit) {
    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Профиль", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Navy)
        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text("Тип пользователя", fontWeight = FontWeight.Bold, color = Navy)
                Spacer(Modifier.height(8.dp))
                listOf("Клиент", "Юридический консультант", "Палата", "Администратор").forEach { option ->
                    Row(
                        Modifier.fillMaxWidth().clickable { onRoleChange(option) }.padding(vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        RadioButton(selected = role == option, onClick = { onRoleChange(option) })
                        Text(option)
                    }
                }
            }
        }
        Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
            Column(Modifier.padding(16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.ReportProblem, tint = Red, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text("Жалоба в палату", color = Navy, fontWeight = FontWeight.Bold)
                }
                Spacer(Modifier.height(6.dp))
                Text("В рабочей версии обращение будет направляться в палату, к которой относится выбранный консультант. Сейчас форма и отправка ещё не подключены.", fontSize = 13.sp, color = Color.DarkGray)
                Spacer(Modifier.height(8.dp))
                OutlinedButton(onClick = { }) { Text("Создать обращение") }
            }
        }
    }
}