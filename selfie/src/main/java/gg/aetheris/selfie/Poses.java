package gg.aetheris.selfie;

/** Arm and head poses for the free hand. The other hand holds the phone out towards the camera. */
public final class Poses {
    private Poses() {}
    public static final String[] NAMES = { "Selfie", "Wave", "Peace sign", "Point", "Thumbs up", "Cheer", "Hand on hip", "Head tilt" };

    /**
     * Pose the model. Angles are radians in Minecraft's model space:
     * xRot below 0 swings an arm forward, leftArm.zRot below 0 lifts the left arm out to the side,
     * leftArm.yRot above 0 turns it in across the body.
     * @param p    [headX, headY, headZ, rArmX, rArmY, rArmZ, lArmX, lArmY, lArmZ]; changed in place
     * @param pose index into NAMES
     * @param age  ticks, for animated poses
     */
    public static void apply(float[] p, int pose, float age) {
        float headX = p[0], headY = p[1];
        // phone hand: reaching out and slightly down to the side, so it leaves the frame at the bottom corner
        // (like holding a phone at arm's length) instead of covering the face
        p[3] = headX + Selfie.armPitch;
        p[4] = headY + Selfie.armYaw;
        p[5] = 0f;
        switch (pose) {
            case 1 -> { // wave
                p[6] = -0.15f; p[7] = 0.1f; p[8] = -2.55f + (float) Math.sin(age * 0.55f) * 0.38f;
            }
            case 2 -> { // peace sign beside the face, head tilted towards it
                p[6] = -2.6f + headX * 0.3f; p[7] = -0.15f + headY * 0.4f; p[8] = -0.78f; p[2] = -0.14f;
            }
            case 3 -> { // point at the camera
                p[6] = -1.55f + headX * 0.8f; p[7] = 0.3f + headY; p[8] = 0f;
            }
            case 4 -> { // thumbs up in front of the chest
                p[6] = -1.05f; p[7] = 0.35f; p[8] = -0.05f;
            }
            case 5 -> { // cheer, arm straight up
                p[6] = -2.95f; p[7] = 0.15f; p[8] = -0.25f + (float) Math.sin(age * 0.3f) * 0.05f;
            }
            case 6 -> { // hand on hip
                p[6] = 0.2f; p[7] = -0.35f; p[8] = -0.75f;
            }
            case 7 -> { // head tilt
                p[2] = 0.24f;
            }
            default -> {}
        }
    }
}
