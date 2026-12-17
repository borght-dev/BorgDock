import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const APP_ID = 'com.borgdock.app';
const FLYOUT_TITLE = 'BorgDock — Flyout';
const NOTIFICATION_TITLE = 'BorgDock — Notification';
const SERVICE = 'com.borgdock.GnomeIntegration';
const HOTKEY_SERVICE = 'com.borgdock.GnomeHotkeys';
const SHORTCUTS = ['main', 'flyout', 'worktrees', 'note-capture', 'work-items', 'sql'];
const APP_BUS = `${APP_ID}.SingleInstance`;
const APP_PATH = '/com/borgdock/app/SingleInstance';
const APP_INTERFACE = 'org.SingleInstance.DBus';
const PANEL_GAP = 4;

export default class BorgDockPlacement extends Extension {
    enable() {
        this._windows = new Map();
        this._pending = new Set();
        this._createdId = global.display.connect('window-created', (_display, window) => {
            if (window.get_client_type() !== Meta.WindowClientType.WAYLAND)
                return;

            // Wayland supplies the title and app ID after window-created.
            // By 'map' Mutter has already decided whether to give it focus.
            const classify = () => {
                if (window.get_title() === NOTIFICATION_TITLE &&
                    window.get_wm_class()?.toLowerCase() === APP_ID)
                    window.set_type(Meta.WindowType.NOTIFICATION);
            };
            this._pending.add(window);
            window.connectObject(
                'notify::title', classify,
                'notify::wm-class', classify,
                'unmanaged', () => this._stopClassifying(window), this);
            classify();
        });
        this._mapId = global.window_manager.connect('map', (_manager, actor) => {
            this._stopClassifying(actor.meta_window);
            this._track(actor.meta_window);
        });
        this._workAreasId = global.display.connect('workareas-changed', () => {
            for (const window of this._windows.keys())
                this._queuePlacement(window);
        });
        for (const actor of global.get_window_actors())
            this._track(actor.meta_window);
        this._serviceId = Gio.bus_own_name_on_connection(
            Gio.DBus.session, SERVICE, Gio.BusNameOwnerFlags.NONE, null, null);
        this._shortcutSettings = this.getSettings('com.borgdock.shortcuts');
        this._keybindings = [];
        for (const action of SHORTCUTS) {
            const name = `borgdock-${action}`;
            const binding = Main.wm.addKeybinding(
                name, this._shortcutSettings, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
                () => this._runShortcut(action));
            if (binding === Meta.KeyBindingAction.NONE)
                console.warn(`BorgDock could not register ${name}`);
            else
                this._keybindings.push(name);
        }
        this._hotkeyServiceId = Gio.bus_own_name_on_connection(
            Gio.DBus.session, HOTKEY_SERVICE, Gio.BusNameOwnerFlags.NONE, null, null);
    }

    disable() {
        Gio.bus_unown_name(this._hotkeyServiceId);
        for (const name of this._keybindings)
            Main.wm.removeKeybinding(name);
        this._shortcutSettings = null;
        Gio.bus_unown_name(this._serviceId);
        global.display.disconnect(this._createdId);
        for (const window of this._pending)
            this._stopClassifying(window);
        global.window_manager.disconnect(this._mapId);
        global.display.disconnect(this._workAreasId);
        for (const window of this._windows.keys())
            this._untrack(window);
        this._windows = null;
    }

    _runShortcut(action) {
        const info = GioUnix.DesktopAppInfo.new(`${APP_ID}.desktop`);
        if (!info)
            return;
        // Keep the launcher's arguments and omit the desktop entry's URI field code.
        const [, command] = GLib.shell_parse_argv(info.get_commandline());
        const launcher = command.filter(arg => arg !== '%u' && arg !== '%U');
        const time = global.get_current_time();
        let hideMain = false;
        if (action === 'main') {
            const main = global.get_window_actors().map(actor => actor.meta_window).find(window =>
                window.get_title() === 'BorgDock' && window.get_wm_class()?.toLowerCase() === APP_ID);
            if (main) {
                hideMain = global.display.focus_window === main;
                if (hideMain)
                    main.minimize();
                else
                    Main.activateWindow(main, time);
            }
        }
        const context = global.create_app_launch_context(time, -1);
        const token = hideMain ? '' : (context.get_startup_notify_id(info, []) ?? '');
        const argv = [...launcher, '--gnome-shortcut', hideMain ? 'hide-main' : action, token];
        const args = new GLib.Variant('(ass)', [argv, GLib.get_home_dir()]);
        Gio.DBus.session.call(APP_BUS, APP_PATH, APP_INTERFACE, 'ExecuteCallback', args,
            null, Gio.DBusCallFlags.NO_AUTO_START, 5000, null, (connection, result) => {
                try {
                    connection.call_finish(result);
                } catch (error) {
                    if (error.matches(Gio.DBusError, Gio.DBusError.NAME_HAS_NO_OWNER) ||
                        error.matches(Gio.DBusError, Gio.DBusError.SERVICE_UNKNOWN)) {
                        try {
                            Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);
                            return;
                        } catch (launchError) {
                            console.error(`BorgDock shortcut launch failed: ${launchError.message}`);
                        }
                    } else {
                        console.error(`BorgDock shortcut failed: ${error.message}`);
                    }
                    if (token)
                        context.launch_failed(token);
                }
            });
    }

    _stopClassifying(window) {
        if (this._pending.delete(window))
            window.disconnectObject(this);
    }

    _track(window) {
        if (![FLYOUT_TITLE, NOTIFICATION_TITLE].includes(window?.get_title()) ||
            window.get_wm_class()?.toLowerCase() !== APP_ID)
            return;

        if (!this._windows.has(window)) {
            this._windows.set(window, {
                idle: 0,
                resize: window.connect('size-changed', () => this._queuePlacement(window)),
                closed: window.connect('unmanaged', () => this._untrack(window)),
            });
        }
        this._queuePlacement(window);
    }

    _untrack(window) {
        const state = this._windows.get(window);
        if (!state)
            return;
        if (state.idle)
            GLib.Source.remove(state.idle);
        window.disconnect(state.resize);
        window.disconnect(state.closed);
        this._windows.delete(window);
    }

    _queuePlacement(window) {
        const state = this._windows.get(window);
        if (!state || state.idle)
            return;
        state.idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            state.idle = 0;
            const monitor = Main.layoutManager.primaryMonitor;
            if (!monitor)
                return GLib.SOURCE_REMOVE;

            const workArea = window.get_work_area_for_monitor(monitor.index);
            const frame = window.get_frame_rect();
            const x = Math.max(workArea.x, workArea.x + workArea.width - frame.width);
            const y = workArea.y + PANEL_GAP;
            if (frame.x !== x || frame.y !== y)
                window.move_frame(false, x, y);
            if (!window.is_above())
                window.make_above();
            return GLib.SOURCE_REMOVE;
        });
    }
}
