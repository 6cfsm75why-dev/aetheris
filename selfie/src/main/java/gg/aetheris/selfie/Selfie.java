package gg.aetheris.selfie;

import com.mojang.blaze3d.platform.InputConstants;

import java.nio.file.Path;
import java.text.SimpleDateFormat;
import java.util.Date;

/**
 * Selfie mode: the version-independent part. Holds the state, reads the keys, works out where the
 * camera goes and draws the selfie screen. Compat (one per Minecraft version) does the rest.
 */
public final class Selfie {
    private Selfie() {}

    public static Config config = new Config();
    public static boolean active;
    public static int pose;
    public static boolean grid = true;
    public static boolean hints = true;
    // camera, relative to the player's face (blocks and degrees)
    public static double dist = 1.35, offX = 0.22, offY = -0.08, turn, tilt;

    static int photos;
    static int capturePending;      // frames left to render without the overlay before the photo is taken
    static int cleanFrames;
    static float flash;             // white flash after a photo, 1 → 0
    static String message; static long messageUntil;
    static Object savedCameraType;
    private static final java.util.Set<Integer> wasDown = new java.util.HashSet<>();


    // ------------------------------------------------------------------ lifecycle

    public static void init(Path gameDir) { config = Config.load(gameDir); }

    public static void toggle() { if (active) exit(); else enter(); }

    public static void enter() {
        if (!config.enabled || !Compat.inWorld()) return;
        active = true;
        savedCameraType = Compat.getCameraType();
        Compat.setFrontCamera();
    }

    public static void exit() {
        if (!active) return;
        active = false; capturePending = 0;
        if (savedCameraType != null) Compat.setCameraType(savedCameraType);
    }

    public static void nextPose(int d) { pose = Math.floorMod(pose + d, Poses.NAMES.length); }

    public static void takePhoto() {
        if (!active || capturePending > 0) return;
        capturePending = 1; cleanFrames = 0;
    }

    // ------------------------------------------------------------------ every client tick

    public static void tick() {
        AutoTest.tick();
        if (!config.enabled) return;
        boolean canUseKeys = Compat.inWorld() && !Compat.screenOpen();
        if (pressed(config.toggleKey) && canUseKeys) toggle();
        if (!active) { flash = 0; return; }
        if (!Compat.inWorld()) { exit(); return; }

        if (capturePending > 0 && cleanFrames >= 2) {
            capturePending = 0;
            String name = "selfie_" + new SimpleDateFormat("yyyy-MM-dd_HH.mm.ss").format(new Date());
            Compat.capture(name, file -> {
                photos++; flash = 1f;
                showMessage(file == null ? "Couldn't save the photo" : "Saved " + file);
            });
        }
        if (!canUseKeys) return;

        boolean shift = down(InputConstants.KEY_LSHIFT) || down(InputConstants.KEY_RSHIFT);
        double step = 0.06;
        if (shift) {
            if (down(InputConstants.KEY_UP)) dist = Math.max(0.55, dist - step);
            if (down(InputConstants.KEY_DOWN)) dist = Math.min(3.2, dist + step);
            if (down(InputConstants.KEY_LEFT)) turn = Math.max(-65, turn - 2.5);
            if (down(InputConstants.KEY_RIGHT)) turn = Math.min(65, turn + 2.5);
        } else {
            if (down(InputConstants.KEY_LEFT)) offX = Math.min(1.2, offX + step * 0.6);
            if (down(InputConstants.KEY_RIGHT)) offX = Math.max(-1.2, offX - step * 0.6);
            if (down(InputConstants.KEY_UP)) offY = Math.min(0.9, offY + step * 0.6);
            if (down(InputConstants.KEY_DOWN)) offY = Math.max(-1.1, offY - step * 0.6);
        }
        if (down(InputConstants.KEY_PAGEUP)) tilt = Math.max(-40, tilt - 2);
        if (down(InputConstants.KEY_PAGEDOWN)) tilt = Math.min(40, tilt + 2);
        if (pressed(InputConstants.KEY_PERIOD)) nextPose(1);
        if (pressed(InputConstants.KEY_COMMA)) nextPose(-1);
        if (pressed(InputConstants.KEY_G)) grid = !grid;
        if (pressed(InputConstants.KEY_H)) hints = !hints;
        if (pressed(InputConstants.KEY_R)) { dist = 1.35; offX = 0.22; offY = -0.08; turn = 0; tilt = 0; }
        if (pressed(InputConstants.KEY_RETURN) || pressed(InputConstants.KEY_NUMPADENTER)) takePhoto();
        if (pressed(InputConstants.KEY_BACKSPACE)) exit();
    }

    static boolean down(int key) { return Compat.keyDown(key); }

    /** True once per key press (not while held). */
    static boolean pressed(int key) {
        boolean d = down(key), was = wasDown.contains(key);
        if (d) wasDown.add(key); else wasDown.remove(key);
        return d && !was;
    }

    static void showMessage(String m) { message = m; messageUntil = System.currentTimeMillis() + 3500; }

    // ------------------------------------------------------------------ camera

    /**
     * Where the camera goes: out in front of the face along the look direction, nudged by the arrow keys,
     * looking back at the face. Returns {x, y, z, yaw, pitch}.
     */
    public static double[] camera(double ex, double ey, double ez, float yaw, float pitch) {
        double py = Math.toRadians(yaw + turn), pp = Math.toRadians(Math.max(-70, Math.min(70, pitch * 0.75 + tilt)));
        double fx = -Math.sin(py) * Math.cos(pp), fy = -Math.sin(pp), fz = Math.cos(py) * Math.cos(pp);
        double ry = Math.toRadians(yaw);
        double rx = -Math.cos(ry), rz = -Math.sin(ry);                 // the player's right
        double cx = ex + fx * dist + rx * offX, cy = ey + fy * dist + offY, cz = ez + fz * dist + rz * offX;
        // aim at the face, shifted half as far as the camera so panning moves the framing
        double tx = ex + rx * offX * 0.5, ty = ey - 0.12 + offY * 0.5, tz = ez + rz * offX * 0.5;
        double dx = tx - cx, dy = ty - cy, dz = tz - cz;
        double camYaw = Math.toDegrees(Math.atan2(-dx, dz));
        double camPitch = Math.toDegrees(Math.atan2(-dy, Math.sqrt(dx * dx + dz * dz)));
        aimArm(ex, ey, ez, yaw, pitch, cx, cy, cz, rx, rz);
        return new double[] { cx, cy, cz, camYaw, camPitch };
    }

    /** Phone arm angles relative to where the head points (radians), worked out each frame from the camera. */
    public static volatile float armPitch = -1.2f, armYaw = 0.3f, armStretch = 1f;
    static final double ARM_LENGTH = 0.70;   // 12 model pixels at player scale

    /**
     * Aim the phone arm from the right shoulder at a point just beside and below the lens, and stretch it so the hand
     * ends up behind the camera (like GTA does). The arm then runs from the shoulder out through the bottom corner of
     * the picture, holding the camera, and the hand itself is never in shot.
     */
    static void aimArm(double ex, double ey, double ez, float yaw, float pitch, double cx, double cy, double cz, double rx, double rz) {
        // shoulder: 5 px to the right of the eyes and 4 px down
        double sx = ex + rx * 0.29, sy = ey - 0.33, sz = ez + rz * 0.29;
        // aim point: well below the camera and out to the side, scaled so it stays off-frame when zoomed out
        double below = 0.32, side = 0.34;
        double ax = cx + rx * side, ay = cy - below, az = cz + rz * side;
        double vx = ax - sx, vy = ay - sy, vz = az - sz;
        double len = Math.sqrt(vx * vx + vy * vy + vz * vz);
        armStretch = (float) Math.max(1.0, (len + 0.25) / ARM_LENGTH);
        // express the arm direction in the head's frame (forward, right, up)
        double py = Math.toRadians(yaw), pp = Math.toRadians(pitch);
        double fx = -Math.sin(py) * Math.cos(pp), fy = -Math.sin(pp), fz = Math.cos(py) * Math.cos(pp);
        double ux = -Math.sin(py) * Math.sin(pp), uy = Math.cos(pp), uz = Math.cos(py) * Math.sin(pp);
        double fwd = vx * fx + vy * fy + vz * fz, rgt = vx * rx + vz * rz, up = vx * ux + vy * uy + vz * uz;
        armPitch = (float) (-Math.PI / 2 + Math.atan2(-up, Math.sqrt(fwd * fwd + rgt * rgt)));
        armYaw = (float) Math.atan2(rgt, Math.max(0.05, fwd));
    }

    // ------------------------------------------------------------------ the selfie screen

    // Minecraft's own colours: tooltip background and purple border, button stone greys, text colours
    static final int TIP_BG = 0xF0100010, TIP_TOP = 0x505000FF, TIP_BOTTOM = 0x5028007F;
    static final int WHITE = 0xFFFFFFFF, GREY = 0xFFAAAAAA, YELLOW = 0xFFFFFF55, GREEN = 0xFF55FF55;

    /** Called each frame from the HUD hook instead of the normal HUD. */
    public static void render(Draw d) {
        if (capturePending > 0) { cleanFrames++; return; }   // keep the photo clean
        int w = d.screenWidth(), h = d.screenHeight();
        if (grid) {
            int c = 0x66FFFFFF;
            d.fill(w / 3, 0, w / 3 + 1, h, c); d.fill(2 * w / 3, 0, 2 * w / 3 + 1, h, c);
            d.fill(0, h / 3, w, h / 3 + 1, c); d.fill(0, 2 * h / 3, w, 2 * h / 3 + 1, c);
        }

        // top left: title and pose
        String title = "Selfie", poseLine = "Pose: " + Poses.NAMES[pose];
        int bw = Math.max(d.width(title), d.width(poseLine)) + 8;
        tooltip(d, 6, 6, bw, 22);
        d.text(title, 10, 9, YELLOW, true);
        d.text(poseLine, 10, 19, GREY, true);

        // top right: photo count
        if (photos > 0) {
            String pc = photos + (photos == 1 ? " photo" : " photos");
            int pw = d.width(pc) + 8;
            tooltip(d, w - pw - 6, 6, pw, 12);
            d.text(pc, w - pw - 2, 9, WHITE, true);
        }

        // bottom: control hints, wrapping onto two rows on small screens
        if (hints) {
            String[][] items = {
                { "\u2190\u2191\u2193\u2192", "Move" }, { "Shift+\u2191\u2193", "Zoom" }, { "Shift+\u2190\u2192", "Turn" },
                { "PgUp/PgDn", "Tilt" }, { ", .", "Pose" }, { "G", "Grid" }, { "R", "Reset" }, { "H", "Hide" },
                { config.toggleName, "Exit" }, { "Enter", "Take photo" } };
            int gap = 8, rowH = 16, maxW = w - 16;
            java.util.List<java.util.List<String[]>> rows = new java.util.ArrayList<>();
            java.util.List<String[]> row = new java.util.ArrayList<>(); int rw = 0;
            for (String[] it : items) {
                int iw = d.width(it[0]) + 6 + 4 + d.width(it[1]);
                if (!row.isEmpty() && rw + gap + iw > maxW - 8) { rows.add(row); row = new java.util.ArrayList<>(); rw = 0; }
                rw += (row.isEmpty() ? 0 : gap) + iw; row.add(it);
            }
            rows.add(row);
            int y = h - 8 - rows.size() * rowH;
            for (java.util.List<String[]> r : rows) {
                int total = 0;
                for (String[] it : r) total += d.width(it[0]) + 10 + d.width(it[1]) + gap;
                total -= gap;
                int x = (w - total) / 2;
                tooltip(d, x - 5, y - 2, total + 10, rowH - 2);
                for (String[] it : r) {
                    int kw = d.width(it[0]) + 6;
                    keycap(d, x, y, kw, 11);
                    d.text(it[0], x + 3, y + 2, WHITE, true);
                    x += kw + 4;
                    boolean photo = it[1].equals("Take photo");
                    d.text(it[1], x, y + 2, photo ? GREEN : WHITE, true);
                    x += d.width(it[1]) + gap;
                }
                y += rowH;
            }
        }

        // message after a photo
        if (message != null && System.currentTimeMillis() < messageUntil) {
            int mw = d.width(message) + 8, mx = (w - mw) / 2, my = hints ? h - 8 - 2 * 16 - 22 : h - 30;
            tooltip(d, mx, my, mw, 12);
            d.text(message, mx + 4, my + 3, WHITE, true);
        }
        if (flash > 0) {
            d.fill(0, 0, w, h, ((int) (flash * 200) << 24) | 0xFFFFFF);
            flash = Math.max(0, flash - 0.08f);
        }
    }

    /** Minecraft's tooltip box: near-black with a purple gradient border. */
    static void tooltip(Draw d, int x, int y, int w, int h) {
        d.fill(x + 1, y, x + w - 1, y + h, TIP_BG);
        d.fill(x, y + 1, x + w, y + h - 1, TIP_BG);
        d.fill(x + 1, y + 1, x + w - 1, y + 2, TIP_TOP);
        d.fill(x + 1, y + h - 2, x + w - 1, y + h - 1, TIP_BOTTOM);
        d.fill(x + 1, y + 2, x + 2, y + h - 2, TIP_TOP);
        d.fill(x + w - 2, y + 2, x + w - 1, y + h - 2, TIP_BOTTOM);
    }

    /** A little stone key, like Minecraft's buttons. */
    static void keycap(Draw d, int x, int y, int w, int h) {
        d.fill(x, y, x + w, y + h, 0xFF000000);
        d.fill(x + 1, y + 1, x + w - 1, y + h - 1, 0xFF6F6F6F);
        d.fill(x + 1, y + 1, x + w - 1, y + 2, 0xFFA8A8A8);
        d.fill(x + 1, y + h - 2, x + w - 1, y + h - 1, 0xFF4A4A4A);
    }
}
