package gg.aetheris.selfie;

/** The few drawing calls the selfie screen needs; each Minecraft version provides its own. */
public interface Draw {
    void fill(int x1, int y1, int x2, int y2, int argb);
    void text(String s, int x, int y, int argb, boolean shadow);
    int width(String s);
    int screenWidth();
    int screenHeight();
}
