package gg.aetheris.selfie.mixin;

import gg.aetheris.selfie.Selfie;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.phys.Vec3;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Puts the camera in front of the face while selfie mode is on. */
@Mixin(Camera.class)
public abstract class CameraMixin {
    @Shadow protected abstract void setPosition(double x, double y, double z);
    @Shadow protected abstract void setRotation(float yRot, float xRot);

    //#if MC >= 260100
    @Inject(method = "alignWithEntity", at = @At("TAIL"))
    private void aetheris$selfie(float partialTick, CallbackInfo ci) { aetheris$place(partialTick); }
    //#elseif MC >= 12111
    @Inject(method = "setup", at = @At("TAIL"))
    private void aetheris$selfie(net.minecraft.world.level.Level level, Entity entity, boolean detached, boolean mirror, float partialTick, CallbackInfo ci) { aetheris$place(partialTick); }
    //#else
    @Inject(method = "setup", at = @At("TAIL"))
    private void aetheris$selfie(net.minecraft.world.level.BlockGetter level, Entity entity, boolean detached, boolean mirror, float partialTick, CallbackInfo ci) { aetheris$place(partialTick); }
    //#endif

    private void aetheris$place(float pt) {
        if (!Selfie.active) return;
        Entity e = Minecraft.getInstance().getCameraEntity();
        if (e == null) return;
        Vec3 eye = e.getEyePosition(pt);
        double[] c = Selfie.camera(eye.x, eye.y, eye.z, e.getViewYRot(pt), e.getViewXRot(pt));
        setRotation((float) c[3], (float) c[4]);
        setPosition(c[0], c[1], c[2]);
    }
}
