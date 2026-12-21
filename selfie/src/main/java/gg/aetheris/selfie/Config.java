package gg.aetheris.selfie;

import com.mojang.blaze3d.platform.InputConstants;
import java.io.*;
import java.nio.file.*;
import java.util.Properties;

/** config/aetheris-selfie.properties, written by the Aetheris launcher. */
public final class Config {
    public boolean enabled = true;
    public int toggleKey = InputConstants.KEY_F6;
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

    static final int[] F = { InputConstants.KEY_F1, InputConstants.KEY_F2, InputConstants.KEY_F3, InputConstants.KEY_F4, InputConstants.KEY_F5,
        InputConstants.KEY_F6, InputConstants.KEY_F7, InputConstants.KEY_F8, InputConstants.KEY_F9, InputConstants.KEY_F10, InputConstants.KEY_F11, InputConstants.KEY_F12 };
    static final int[] LETTERS = { InputConstants.KEY_A, InputConstants.KEY_B, InputConstants.KEY_C, InputConstants.KEY_D, InputConstants.KEY_E,
        InputConstants.KEY_F, InputConstants.KEY_G, InputConstants.KEY_H, InputConstants.KEY_I, InputConstants.KEY_J, InputConstants.KEY_K,
        InputConstants.KEY_L, InputConstants.KEY_M, InputConstants.KEY_N, InputConstants.KEY_O, InputConstants.KEY_P, InputConstants.KEY_Q,
        InputConstants.KEY_R, InputConstants.KEY_S, InputConstants.KEY_T, InputConstants.KEY_U, InputConstants.KEY_V, InputConstants.KEY_W,
        InputConstants.KEY_X, InputConstants.KEY_Y, InputConstants.KEY_Z };
    static final int[] DIGITS = { InputConstants.KEY_0, InputConstants.KEY_1, InputConstants.KEY_2, InputConstants.KEY_3, InputConstants.KEY_4,
        InputConstants.KEY_5, InputConstants.KEY_6, InputConstants.KEY_7, InputConstants.KEY_8, InputConstants.KEY_9 };

    static int keyCode(String k) {
        if (k.matches("F([1-9]|1[0-2])")) return F[Integer.parseInt(k.substring(1)) - 1];
        if (k.length() == 1 && k.charAt(0) >= 'A' && k.charAt(0) <= 'Z') return LETTERS[k.charAt(0) - 'A'];
        if (k.length() == 1 && k.charAt(0) >= '0' && k.charAt(0) <= '9') return DIGITS[k.charAt(0) - '0'];
        return switch (k) { case "INSERT" -> InputConstants.KEY_INSERT; case "HOME" -> InputConstants.KEY_HOME; case "END" -> InputConstants.KEY_END;
            case "PAGEUP" -> InputConstants.KEY_PAGEUP; case "PAGEDOWN" -> InputConstants.KEY_PAGEDOWN; default -> -1; };
    }
}
