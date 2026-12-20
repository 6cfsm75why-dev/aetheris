package fake;
import java.io.*; import java.nio.file.*;
public class ServerMain {
  static void log(String l, String m) { System.out.println("[" + java.time.LocalTime.now().withNano(0) + "] [Server thread/" + l + "]: " + m); System.out.flush(); }
  public static void main(String[] a) throws Exception {
    log("INFO", "Starting minecraft server version 1.21.1 (fake)");
    if (!new File("eula.txt").exists()) { log("WARN", "You need to agree to the EULA"); System.exit(1); }
    log("INFO", "Loading properties"); Thread.sleep(400);
    log("INFO", "Done (1.234s)! For help, type \"help\"");
    new Thread(() -> { try { Thread.sleep(2500); } catch (Exception e) {} log("INFO", "Steve_Test joined the game"); }).start();
    BufferedReader r = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = r.readLine()) != null) {
      line = line.trim();
      if (line.equals("stop")) { log("INFO", "Stopping the server"); log("INFO", "Saving worlds"); System.exit(0); }
      else if (line.equals("list")) log("INFO", "There are 1 of a max of 20 players online: Steve_Test");
      else if (line.equals("tick query")) { log("INFO", "The game is running normally"); log("INFO", "Target tick rate: 20.0 per second."); log("INFO", "Average time per tick: 3.2ms (Target: 50.0ms)"); }
      else if (line.startsWith("say ")) log("INFO", "[Server] " + line.substring(4));
      else if (line.startsWith("op ")) { String n = line.substring(3); log("INFO", "Made " + n + " a server operator"); Files.write(Paths.get("ops.json"), ("[{\"uuid\":\"x\",\"name\":\"" + n + "\",\"level\":4}]").getBytes()); }
      else log("INFO", "Unknown or incomplete command: " + line);
    }
  }
}
