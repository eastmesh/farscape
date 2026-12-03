#!/usr/bin/python3
from pathlib import Path
import gi
import webbrowser

gi.require_version("Gtk", "3.0")
gi.require_version("AyatanaAppIndicator3", "0.1")
from gi.repository import Gtk, AyatanaAppIndicator3 as Indicator


def main():
    icon = str(Path(__file__).with_name("icon.png"))
    tray = Indicator.Indicator.new("eastmesh-timeline", icon, Indicator.IndicatorCategory.COMMUNICATIONS)
    menu = Gtk.Menu()
    def open_web():
        bind = (Path.home() / ".config/meshcore-timeline/bind").read_text().strip()
        if bind.startswith("0.0.0.0:"):
            bind = "127.0.0.1:" + bind.split(":", 1)[1]
        webbrowser.open("http://" + bind + "/")
    def add(label, action):
        item = Gtk.MenuItem(label=label)
        item.connect("activate", lambda _: action())
        menu.append(item)
    add("Open MeshCore web UI", open_web)
    add("Quit tray (keep service running)", Gtk.main_quit)
    menu.show_all()
    tray.set_menu(menu)
    tray.set_status(Indicator.IndicatorStatus.ACTIVE)
    Gtk.main()


if __name__ == "__main__":
    main()
