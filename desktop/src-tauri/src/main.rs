#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
  menu::{Menu, MenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Manager,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use url::Url;

const HUB_WIDGET: &str = "http://127.0.0.1:8080/#chat?chrome=widget";
const HUB_HUD: &str = "http://127.0.0.1:8080/#chat";

fn hub_up() -> bool {
  std::net::TcpStream::connect_timeout(
    &"127.0.0.1:8080".parse().unwrap(),
    std::time::Duration::from_millis(400),
  )
  .is_ok()
}

fn navigate_hub(app: &AppHandle, url: &str) {
  if let Some(win) = app.get_webview_window("main") {
    if hub_up() {
      if let Ok(parsed) = Url::parse(url) {
        let _ = win.navigate(parsed);
      }
    }
    let _ = win.show();
    let _ = win.set_focus();
  }
}

fn apply_widget(app: &AppHandle) {
  if let Some(win) = app.get_webview_window("main") {
    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize {
      width: 420.0,
      height: 640.0,
    }));
    let _ = win.set_always_on_top(true);
    let _ = win.set_decorations(false);
  }
  navigate_hub(app, HUB_WIDGET);
}

fn apply_hud(app: &AppHandle) {
  if let Some(win) = app.get_webview_window("main") {
    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize {
      width: 1100.0,
      height: 800.0,
    }));
    let _ = win.set_always_on_top(false);
    let _ = win.set_decorations(false);
  }
  navigate_hub(app, HUB_HUD);
}

fn toggle_visible(app: &AppHandle) {
  if let Some(win) = app.get_webview_window("main") {
    if win.is_visible().unwrap_or(false) {
      let _ = win.hide();
    } else {
      let _ = win.show();
      let _ = win.set_focus();
    }
  }
}

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_global_shortcut::Builder::new().build())
    .setup(|app| {
      let handle = app.handle().clone();
      if hub_up() {
        apply_widget(&handle);
      }

      let show_widget = MenuItem::with_id(app, "widget", "Show widget", true, None::<&str>)?;
      let show_hud = MenuItem::with_id(app, "hud", "Show HUD", true, None::<&str>)?;
      let toggle = MenuItem::with_id(app, "toggle", "Show / hide", true, None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&show_widget, &show_hud, &toggle, &quit])?;

      let _tray = TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .tooltip("AGInt")
        .on_menu_event(move |app, event| match event.id.as_ref() {
          "widget" => apply_widget(app),
          "hud" => apply_hud(app),
          "toggle" => toggle_visible(app),
          "quit" => app.exit(0),
          _ => {}
        })
        .on_tray_icon_event(|tray, event| {
          if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
          } = event
          {
            toggle_visible(tray.app_handle());
          }
        })
        .build(app)?;

      let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyA);
      app.global_shortcut().on_shortcut(shortcut, move |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
          toggle_visible(app);
        }
      })?;

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running AGInt shell");
}
