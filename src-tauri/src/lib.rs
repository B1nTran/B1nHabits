use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct TaskItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub category: String,
    pub icon: String,
    pub streak: i32,
    pub completed_today: bool,
    pub target_count: i32,
    pub current_count: i32,
    pub unit: String,
    pub duration_minutes: i32,
    pub total_completions: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct DayRecord {
    pub date: String,
    pub completed_tasks: i32,
    pub total_tasks: i32,
    pub earned_xp: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct DailyData {
    pub last_date: String,
    pub sound_enabled: bool,
    pub auto_start_with_windows: bool,
    pub reminder_enabled: bool,
    pub reminder_interval_minutes: i32,
    pub compact_mode: bool,
    pub theme_name: String,
    pub total_xp: i32,
    pub focus_minutes_total: i32,
    pub tasks: Vec<TaskItem>,
    pub history: Vec<DayRecord>,
}

impl Default for DailyData {
    fn default() -> Self {
        Self {
            last_date: Local::now().format("%Y-%m-%d").to_string(),
            sound_enabled: true,
            auto_start_with_windows: false,
            reminder_enabled: true,
            reminder_interval_minutes: 45,
            compact_mode: false,
            theme_name: "Noir".to_string(),
            total_xp: 0,
            focus_minutes_total: 0,
            tasks: Vec::new(),
            history: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct AIReminderPayload {
    pub title: String,
    pub message: String,
    pub suggested_task_id: Option<String>,
    pub suggested_task_title: Option<String>,
}

fn data_file_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    }
    Ok(dir.join("daily_data.json"))
}

fn rollover_day_if_needed(data: &mut DailyData) {
    let today = Local::now().format("%Y-%m-%d").to_string();
    if data.last_date == today {
        return;
    }

    if !data.last_date.is_empty() && !data.tasks.is_empty() {
        let completed = data.tasks.iter().filter(|t| t.completed_today).count() as i32;
        let total = data.tasks.len() as i32;
        let prev_date = data.last_date.clone();
        if !data.history.iter().any(|h| h.date == prev_date) {
            data.history.push(DayRecord {
                date: prev_date,
                completed_tasks: completed,
                total_tasks: total,
                earned_xp: completed * 25,
            });
        }
        if data.history.len() > 60 {
            let drain_count = data.history.len() - 60;
            data.history.drain(0..drain_count);
        }
    }

    for task in &mut data.tasks {
        if !task.completed_today {
            task.streak = 0;
        }
        task.completed_today = false;
        task.current_count = 0;
    }

    data.last_date = today;
}

fn update_today_history(data: &mut DailyData) {
    let today = Local::now().format("%Y-%m-%d").to_string();
    let completed = data.tasks.iter().filter(|t| t.completed_today).count() as i32;
    let total = data.tasks.len() as i32;
    let earned = completed * 25;

    if let Some(rec) = data.history.iter_mut().find(|h| h.date == today) {
        rec.completed_tasks = completed;
        rec.total_tasks = total;
        rec.earned_xp = rec.earned_xp.max(earned);
    } else {
        data.history.push(DayRecord {
            date: today,
            completed_tasks: completed,
            total_tasks: total,
            earned_xp: earned,
        });
    }
}

#[tauri::command]
fn load_data(app: tauri::AppHandle) -> Result<DailyData, String> {
    let path = data_file_path(&app)?;
    let mut data = if path.exists() {
        let raw = fs::read_to_string(&path).map_err(|e| format!("Read error: {e}"))?;
        serde_json::from_str::<DailyData>(&raw).unwrap_or_default()
    } else {
        DailyData::default()
    };

    rollover_day_if_needed(&mut data);
    data.auto_start_with_windows = is_auto_start_enabled();
    Ok(data)
}

#[tauri::command]
fn save_data(app: tauri::AppHandle, mut data: DailyData) -> Result<DailyData, String> {
    rollover_day_if_needed(&mut data);
    update_today_history(&mut data);

    let path = data_file_path(&app)?;
    let json = serde_json::to_string_pretty(&data).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("Write error: {e}"))?;
    Ok(data)
}

#[tauri::command]
fn is_auto_start_enabled() -> bool {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "B1nHabits",
            ])
            .output();
        return matches!(output, Ok(o) if o.status.success());
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[tauri::command]
fn set_auto_start(enabled: bool) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        if enabled {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Cannot locate exe: {e}"))?
                .to_string_lossy()
                .to_string();
            let val = format!("\"{exe}\"");
            let status = Command::new("reg")
                .args(["add", key, "/v", "B1nHabits", "/t", "REG_SZ", "/d", &val, "/f"])
                .status()
                .map_err(|e| format!("Failed to run reg add: {e}"))?;
            if !status.success() {
                return Err("Registry update failed".to_string());
            }
        } else {
            let _ = Command::new("reg")
                .args(["delete", key, "/v", "B1nHabits", "/f"])
                .status();
        }
        Ok(is_auto_start_enabled())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        Ok(false)
    }
}

#[tauri::command]
fn set_always_on_top(window: tauri::Window, on_top: bool) -> Result<(), String> {
    window
        .set_always_on_top(on_top)
        .map_err(|e| format!("Failed to set always on top: {e}"))
}

#[tauri::command]
fn get_ai_coach_message(data: DailyData) -> AIReminderPayload {
    let pending: Vec<&TaskItem> = data.tasks.iter().filter(|t| !t.completed_today).collect();
    let total = data.tasks.len();
    let done = total.saturating_sub(pending.len());

    if total == 0 {
        return AIReminderPayload {
            title: "AI Coach • Khởi đầu mới".to_string(),
            message: "Bạn chưa có thói quen nào hôm nay. Hãy thêm 1–3 thói quen nhỏ (như Uống nước, Đọc sách 15 phút) để bắt đầu tích lũy XP!".to_string(),
            suggested_task_id: None,
            suggested_task_title: None,
        };
    }

    if pending.is_empty() {
        return AIReminderPayload {
            title: "AI Coach • Xuất sắc!".to_string(),
            message: format!(
                "Bạn đã hoàn thành 100% ({done}/{total}) thói quen hôm nay và tích được {} XP! Hãy nghỉ ngơi hoặc bật Focus Timer cho mục tiêu sâu hơn.",
                data.total_xp
            ),
            suggested_task_id: None,
            suggested_task_title: None,
        };
    }

    let priority = pending
        .iter()
        .max_by_key(|t| t.streak)
        .copied()
        .unwrap_or(pending[0]);

    let hour = Local::now().format("%H").to_string().parse::<u32>().unwrap_or(12);
    let time_hint = if hour < 12 {
        "Buổi sáng là thời điểm vàng"
    } else if hour < 18 {
        "Buổi chiều giữ nhịp độ nhé"
    } else {
        "Sắp hết ngày rồi, đừng để đứt chuỗi"
    };

    let msg = if priority.streak > 0 {
        format!(
            "{time_hint}! Thói quen \"{}\" đang có chuỗi {} ngày liên tiếp. Chỉ cần {} {} nữa là giữ vững streak!",
            priority.title,
            priority.streak,
            (priority.target_count - priority.current_count).max(1),
            if priority.unit.is_empty() { "lần" } else { &priority.unit }
        )
    } else {
        format!(
            "{time_hint}! Bạn còn {} thói quen chưa xong ({done}/{total}). Bắt đầu nhanh với \"{}\" ({} phút) nhé!",
            pending.len(),
            priority.title,
            priority.duration_minutes.max(5)
        )
    };

    AIReminderPayload {
        title: "AI Coach • Nhắc nhẹ".to_string(),
        message: msg,
        suggested_task_id: Some(priority.id.clone()),
        suggested_task_title: Some(priority.title.clone()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Mở B1nHabits", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Thoát", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("B1nHabits — Daily Habit & Focus")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(win) = tray.app_handle().get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_data,
            save_data,
            is_auto_start_enabled,
            set_auto_start,
            set_always_on_top,
            get_ai_coach_message
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
