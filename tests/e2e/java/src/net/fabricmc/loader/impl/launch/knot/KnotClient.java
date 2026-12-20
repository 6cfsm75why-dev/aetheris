package net.fabricmc.loader.impl.launch.knot;
public class KnotClient {
  public static void main(String[] a) throws Exception {
    System.out.println("[12:00:00] [main/INFO]: Loading 2 mods: fabricloader 0.16.9 (fake Fabric)");
    net.minecraft.client.main.Main.main(a);
  }
}
