package gg.aetheris.selfie;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;

public class SelfieBoot implements ClientModInitializer {
    @Override public void onInitializeClient() { Selfie.init(FabricLoader.getInstance().getGameDir()); }
}
