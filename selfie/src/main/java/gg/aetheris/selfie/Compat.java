package gg.aetheris.selfie;

import com.mojang.blaze3d.pipeline.RenderTarget;
import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.CameraType;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;

import java.io.File;
import java.util.function.Consumer;

/** Calls whose names differ between Minecraft versions. Lines are chosen per version when the jar is built. */
public final class Compat {
    private Compat() {}
    static Minecraft mc() { return Minecraft.getInstance(); }

    public static boolean inWorld() { return mc().player != null && mc().level != null; }

    public static boolean screenOpen() {
        //#if MC >= 260200
        return mc().gui.screen() != null;
        //#else
        return mc().screen != null;
        //#endif
    }

    public static boolean keyDown(int key) {
        //#if MC >= 260300
        return com.mojang.blaze3d.platform.InputConstants.isKeyDown(key);
        //#elseif MC >= 12109
        return com.mojang.blaze3d.platform.InputConstants.isKeyDown(mc().getWindow(), key);
        //#else
        return com.mojang.blaze3d.platform.InputConstants.isKeyDown(mc().getWindow().getWindow(), key);
        //#endif
    }

    public static Object getCameraType() { return mc().options.getCameraType(); }
    public static void setCameraType(Object t) { mc().options.setCameraType((CameraType) t); }
    public static void setFrontCamera() { mc().options.setCameraType(CameraType.THIRD_PERSON_FRONT); }

    static RenderTarget target() {
        //#if MC >= 260200
        return mc().gameRenderer.mainRenderTarget();
        //#else
        return mc().getMainRenderTarget();
        //#endif
    }

    /** Save what's on screen now as screenshots/<name>.png; `done` gets the file name, or null on failure. */
    public static void capture(String name, Consumer<String> done) {
        File dir = new File(mc().gameDirectory, "screenshots");
        dir.mkdirs();
        File f = new File(dir, name + ".png");
        for (int i = 1; f.exists(); i++) f = new File(dir, name + "_" + i + ".png");
        File file = f;
        captureTo(file, ok -> done.accept(ok ? file.getName() : null));
    }

    public static void captureTo(File f, Consumer<Boolean> done) {
        //#if MC >= 12105
        Screenshot.takeScreenshot(target(), img -> save(img, f, done));
        //#else
        save(Screenshot.takeScreenshot(target()), f, done);
        //#endif
    }

    private static void save(NativeImage img, File f, Consumer<Boolean> done) {
        Thread t = new Thread(() -> {
            boolean ok = false;
            try { img.writeToFile(f); ok = true; } catch (Exception e) { e.printStackTrace(); }
            finally { img.close(); }
            boolean r = ok;
            mc().execute(() -> done.accept(r));
        }, "Aetheris selfie save");
        t.setDaemon(true);
        t.start();
    }

    public static void stopGame() { mc().stop(); }
}
