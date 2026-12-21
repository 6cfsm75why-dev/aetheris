package gg.aetheris.selfie;

import java.io.File;
import java.nio.file.*;
import java.util.*;

/**
 * Self-test, only when started with -Daetheris.selfie.autotest=<folder>. Once in a world it opens selfie mode,
 * changes pose, grid and hints, takes pictures of the screen and a real photo, then writes result.txt and quits.
 */
final class AutoTest {
    private AutoTest() {}
    static final String DIR = System.getProperty("aetheris.selfie.autotest");
    static int t = -1;
    static final List<String> log = new ArrayList<>();
    static boolean failed;

    static void tick() {
        if (DIR == null) return;
        if (t < 0) {
            if (Compat.inWorld() && !Compat.screenOpen()) { t = 0; new File(DIR).mkdirs(); } else return;
        }
        t++;
        try {
            switch (t) {
                case 80 -> { Selfie.enter(); check("selfie mode opens", Selfie.active); }
                case 85 -> check("camera switched to front view", String.valueOf(Compat.getCameraType()).contains("FRONT"));
                case 100 -> Selfie.hints = false;
                case 115 -> shot("0-default-no-hints");
                case 116 -> Selfie.hints = true;
                case 135 -> shot("1-selfie-screen");
                case 125 -> { Selfie.nextPose(1); Selfie.grid = false; check("pose is Wave", Poses.NAMES[Selfie.pose].equals("Wave")); }
                case 160 -> shot("2-wave");
                case 165 -> { Selfie.nextPose(1); Selfie.dist = 1.0; Selfie.offX = -0.25; }
                case 200 -> shot("3-peace-closer");
                case 205 -> { Selfie.pose = 3; Selfie.dist = 2.2; Selfie.turn = 30; Selfie.hints = false; Selfie.grid = true; }
                case 240 -> shot("4-point-wide-turned");
                case 245 -> { Selfie.pose = 0; Selfie.turn = 0; Selfie.dist = 1.35; Selfie.offX = 0.22; Selfie.hints = true; Selfie.takePhoto(); }
                case 330 -> {
                    File[] photos = new File(Compat.mc().gameDirectory, "screenshots").listFiles((d, n) -> n.startsWith("selfie_"));
                    boolean ok = photos != null && photos.length > 0 && photos[0].length() > 1000;
                    check("photo saved to screenshots" + (ok ? " (" + photos[0].getName() + ", " + photos[0].length() / 1024 + " KB)" : ""), ok);
                    if (ok) Files.copy(photos[0].toPath(), Path.of(DIR, "5-photo.png"), StandardCopyOption.REPLACE_EXISTING);
                    shot("6-after-photo");
                }
                case 340 -> { Selfie.exit(); check("selfie mode closes", !Selfie.active); }
                case 345 -> check("camera back to first person", String.valueOf(Compat.getCameraType()).contains("FIRST"));
                case 380 -> shot("7-after-exit");
                case 400 -> { write(); Compat.stopGame(); }
                default -> {}
            }
        } catch (Throwable e) { check("no errors (" + e + ")", false); write(); Compat.stopGame(); }
    }

    static void check(String what, boolean ok) { log.add((ok ? "PASS " : "FAIL ") + what); failed |= !ok; }

    static void shot(String name) {
        Compat.captureTo(new File(DIR, name + ".png"), ok -> check("picture " + name, ok));
    }

    static void write() {
        try {
            Files.createDirectories(Path.of(DIR));
            log.add(failed ? "RESULT FAIL" : "RESULT PASS");
            Files.write(Path.of(DIR, "result.txt"), log);
        } catch (Exception ignored) {}
    }
}
