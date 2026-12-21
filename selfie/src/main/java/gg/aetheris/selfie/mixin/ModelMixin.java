package gg.aetheris.selfie.mixin;

import gg.aetheris.selfie.Poses;
import gg.aetheris.selfie.Selfie;
import net.minecraft.client.Minecraft;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.geom.ModelPart;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Holds the phone out and applies the chosen pose, only on your own player and only in selfie mode. */
@Mixin(HumanoidModel.class)
public abstract class ModelMixin {
    @Shadow @Final public ModelPart head;
    @Shadow @Final public ModelPart rightArm;
    @Shadow @Final public ModelPart leftArm;

    //#if MC >= 12109
    @Inject(method = "setupAnim(Lnet/minecraft/client/renderer/entity/state/HumanoidRenderState;)V", at = @At("TAIL"))
    private void aetheris$pose(net.minecraft.client.renderer.entity.state.HumanoidRenderState s, CallbackInfo ci) {
        if (s instanceof net.minecraft.client.renderer.entity.state.AvatarRenderState a && aetheris$isMe(a.id)) aetheris$apply(s.ageInTicks); else aetheris$unstretch();
    }
    //#elseif MC >= 12102
    @Inject(method = "setupAnim(Lnet/minecraft/client/renderer/entity/state/HumanoidRenderState;)V", at = @At("TAIL"))
    private void aetheris$pose(net.minecraft.client.renderer.entity.state.HumanoidRenderState s, CallbackInfo ci) {
        if (s instanceof net.minecraft.client.renderer.entity.state.PlayerRenderState p && aetheris$isMe(p.id)) aetheris$apply(s.ageInTicks); else aetheris$unstretch();
    }
    //#else
    @Inject(method = "setupAnim(Lnet/minecraft/world/entity/LivingEntity;FFFFF)V", at = @At("TAIL"))
    private void aetheris$pose(net.minecraft.world.entity.LivingEntity e, float limbSwing, float limbAmount, float age, float headYaw, float headPitch, CallbackInfo ci) {
        if (aetheris$isMe(e.getId())) aetheris$apply(age); else aetheris$unstretch();
    }
    //#endif

    private boolean aetheris$stretched;

    /** Not our player (or selfie off): undo any stretch left from the last frame. */
    private void aetheris$unstretch() {
        if (!aetheris$stretched) return;
        aetheris$stretched = false;
        aetheris$scale(1f);
    }

    private void aetheris$scale(float y) {
        rightArm.yScale = y;
        //#if MC < 12102
        if ((Object) this instanceof net.minecraft.client.model.PlayerModel<?> pm) pm.rightSleeve.yScale = y;
        //#endif
    }

    private static boolean aetheris$isMe(int id) {
        Minecraft mc = Minecraft.getInstance();
        return Selfie.active && mc.player != null && mc.player.getId() == id;
    }

    private void aetheris$apply(float age) {
        float[] p = { head.xRot, head.yRot, head.zRot, rightArm.xRot, rightArm.yRot, rightArm.zRot, leftArm.xRot, leftArm.yRot, leftArm.zRot };
        Poses.apply(p, Selfie.pose, age);
        head.zRot = p[2];
        rightArm.xRot = p[3]; rightArm.yRot = p[4]; rightArm.zRot = p[5];
        leftArm.xRot = p[6]; leftArm.yRot = p[7]; leftArm.zRot = p[8];
        aetheris$scale(Selfie.armStretch);
        aetheris$stretched = true;
    }
}
