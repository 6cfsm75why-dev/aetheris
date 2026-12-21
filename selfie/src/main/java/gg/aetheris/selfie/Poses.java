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
        // phone hand: held out along the look direction, a little towards the middle
        p[3] = -1.5708f + headX * 0.85f;
        p[4] = headY - 0.18f;
        p[5] = 0f;
        switch (pose) {
            case 1 -> { // wave
                p[6] = -0.15f; p[7] = 0.1f; p[8] = -2.55f + (float) Math.sin(age * 0.55f) * 0.38f;
            }
            case 2 -> { // peace sign by the face, head tilted
                p[6] = -2.25f + headX * 0.4f; p[7] = 0.55f + headY * 0.5f; p[8] = 0.05f; p[2] = -0.16f;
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
