package net.minecraft.client.main;
import java.nio.file.*;
public class Main {
  static void ev(String lvl, String thread, String msg) {
    System.out.println("<log4j:Event logger=\"net.minecraft.client.Minecraft\" timestamp=\"" + System.currentTimeMillis() + "\" level=\"" + lvl + "\" thread=\"" + thread + "\">");
    System.out.println("  <log4j:Message><![CDATA[" + msg + "]]></log4j:Message>");
    System.out.println("</log4j:Event>");
    System.out.flush();
  }
  public static void main(String[] a) throws Exception {
    String user = "?", gameDir = ".", token = "", ver = "?";
    for (int i = 0; i < a.length - 1; i++) {
      if (a[i].equals("--username")) user = a[i + 1];
      if (a[i].equals("--gameDir")) gameDir = a[i + 1];
      if (a[i].equals("--accessToken")) token = a[i + 1];
      if (a[i].equals("--version")) ver = a[i + 1];
    }
    ev("INFO", "Render thread", "Setting user: " + user);
    ev("INFO", "Render thread", "Fake Minecraft " + ver + " on Java " + System.getProperty("java.version") + ", max heap " + (Runtime.getRuntime().maxMemory() / 1048576) + " MB");
    System.out.println("[12:00:01] [Render thread/WARN]: Plain text warning line");
    System.out.println("Token check: " + token);
    try { Class.forName("com.example.FakeLib"); ev("INFO", "main", "FakeLib loaded from classpath"); } catch (Exception e) { ev("ERROR", "main", "FakeLib missing from classpath"); }
    System.out.println("ARGS: " + String.join(" ", a).replace(token, "<tok>"));
    Path g = Paths.get(gameDir);
    if (Files.exists(g.resolve("crash.flag"))) {
      ev("ERROR", "Render thread", "Something went wrong");
      System.out.println("<log4j:Event logger=\"x\" timestamp=\"1\" level=\"FATAL\" thread=\"Render thread\"><log4j:Message><![CDATA[Unreported exception thrown!]]></log4j:Message><log4j:Throwable><![CDATA[java.lang.OutOfMemoryError: Java heap space\n\tat net.minecraft.Foo.bar(Foo.java:1)]]></log4j:Throwable></log4j:Event>");
      System.out.println("---- Minecraft Crash Report ----");
      System.exit(-1);
    }
    int n = 0;
    while (true) { Thread.sleep(700); ev(n % 5 == 4 ? "WARN" : "INFO", "Render thread", "Tick " + (n++)); }
  }
}
