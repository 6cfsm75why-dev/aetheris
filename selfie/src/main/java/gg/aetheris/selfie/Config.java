package gg.aetheris.selfie;

import org.lwjgl.glfw.GLFW;
import java.io.*;
import java.nio.file.*;
import java.util.Properties;

/** config/aetheris-selfie.properties, written by the Aetheris launcher. */
public final class Config {
    public boolean enabled = true;
    public int toggleKey = GLFW.GLFW_KEY_F6;
    public String toggleName = "F6";

    public static Config load(Path gameDir) {
        Config c = new Config();
        Path f = gameDir.resolve("config").resolve("aetheris-selfie.properties");
        try {
            if (Files.exists(f)) {
                Properties p = new Properties();
                try (Reader r = Files.newBufferedReader(f)) { p.load(r); }
                c.enabled = !"false".equalsIgnoreCase(p.getProperty("enabled", "true").trim());
                String k = p.getProperty("key", "F6").trim().toUpperCase();
                int code = keyCode(k);
                if (code > 0) { c.toggleKey = code; c.toggleName = k; }
            } else {
                Files.createDirectories(f.getParent());
                Files.writeString(f, "# Aetheris Selfie. Change these in Aetheris > Settings > Selfie mode.\nenabled=true\nkey=F6\n");
            }
        } catch (Exception ignored) {}
        return c;
    }

    static int keyCode(String k) {
        if (k.matches("F([1-9]|1[0-2])")) return GLFW.GLFW_KEY_F1 + Integer.parseInt(k.substring(1)) - 1;
        if (k.length() == 1 && k.charAt(0) >= 'A' && k.charAt(0) <= 'Z') return GLFW.GLFW_KEY_A + (k.charAt(0) - 'A');
        if (k.length() == 1 && k.charAt(0) >= '0' && k.charAt(0) <= '9') return GLFW.GLFW_KEY_0 + (k.charAt(0) - '0');
        return switch (k) { case "INSERT" -> GLFW.GLFW_KEY_INSERT; case "HOME" -> GLFW.GLFW_KEY_HOME; case "END" -> GLFW.GLFW_KEY_END;
            case "PAGEUP" -> GLFW.GLFW_KEY_PAGE_UP; case "PAGEDOWN" -> GLFW.GLFW_KEY_PAGE_DOWN; default -> -1; };
    }
}
