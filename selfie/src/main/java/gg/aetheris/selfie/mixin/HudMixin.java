package gg.aetheris.selfie.mixin;

import gg.aetheris.selfie.Draw;
import gg.aetheris.selfie.Selfie;
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Swaps the normal HUD for the selfie screen while selfie mode is on. */
//#if MC >= 260200
@Mixin(net.minecraft.client.gui.Hud.class)
//#else
@Mixin(net.minecraft.client.gui.Gui.class)
//#endif
public abstract class HudMixin {

    //#if MC >= 260400
    @Inject(method = "extractRenderState", at = @At("HEAD"), cancellable = true)
    private void aetheris$selfieHud(net.minecraft.client.gui.GuiGraphicsExtractor g, CallbackInfo ci) { aetheris$draw(g, ci); }
    //#elseif MC >= 260100
    @Inject(method = "extractRenderState", at = @At("HEAD"), cancellable = true)
    private void aetheris$selfieHud(net.minecraft.client.gui.GuiGraphicsExtractor g, net.minecraft.client.DeltaTracker t, CallbackInfo ci) { aetheris$draw(g, ci); }
    //#elseif MC >= 12100
    @Inject(method = "render", at = @At("HEAD"), cancellable = true)
    private void aetheris$selfieHud(net.minecraft.client.gui.GuiGraphics g, net.minecraft.client.DeltaTracker t, CallbackInfo ci) { aetheris$draw(g, ci); }
    //#else
    @Inject(method = "render", at = @At("HEAD"), cancellable = true)
    private void aetheris$selfieHud(net.minecraft.client.gui.GuiGraphics g, float t, CallbackInfo ci) { aetheris$draw(g, ci); }
    //#endif

    //#if MC >= 260100
    private static void aetheris$draw(net.minecraft.client.gui.GuiGraphicsExtractor g, CallbackInfo ci) {
    //#else
    private static void aetheris$draw(net.minecraft.client.gui.GuiGraphics g, CallbackInfo ci) {
    //#endif
        if (!Selfie.active) return;
        Minecraft mc = Minecraft.getInstance();
        Selfie.render(new Draw() {
            public void fill(int x1, int y1, int x2, int y2, int argb) { g.fill(x1, y1, x2, y2, argb); }
            public void text(String s, int x, int y, int argb, boolean shadow) {
                //#if MC >= 260100
                g.text(mc.font, s, x, y, argb, shadow);
                //#else
                g.drawString(mc.font, s, x, y, argb, shadow);
                //#endif
            }
            public int width(String s) { return mc.font.width(s); }
            public int screenWidth() { return g.guiWidth(); }
            public int screenHeight() { return g.guiHeight(); }
        });
        ci.cancel();
    }
}
