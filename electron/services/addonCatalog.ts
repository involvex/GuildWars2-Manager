import type { AddonId, AddonManifest } from "../../src/shared/types";

/**
 * Curated DX11-era Guild Wars 2 addon manifests.
 * Intentionally excludes megai2/d912pxy (archived DX9 proxy) and
 * Krappa322/arcdps_healing_stats (skipped).
 * Gw2Hook (d3d9.dll) is DX9-only and handled strictly via legacy detection.
 */
export const ADDON_CATALOG: AddonManifest[] = [
  {
    id: "nexus",
    name: "Raidcore Nexus",
    description:
      "Modern DX11 in-game addon loader and library. Supports hot-loading, auto-updates, volatile addon protection, and chainloading.",
    category: "loader",
    homepage: "https://raidcore.gg/Nexus",
    source: {
      type: "github-release",
      repo: "RaidcoreGG/Nexus",
      assetPattern: "d3d11\\.dll$",
    },
    requires: [],
    conflictsWith: [],
    preservePaths: ["addons/"],
    notes:
      "When Nexus is active, ArcDPS loads from addons/arcdps.dll instead of root d3d11.dll.",
  },
  {
    id: "arcdps",
    name: "ArcDPS",
    description:
      "Combat metrics overlay and plugin API for Guild Wars 2 (DX11). Required for ArcDPS extensions such as arcdps-bhud.",
    category: "plugin",
    homepage: "https://www.deltaconnected.com/arcdps/",
    source: {
      type: "direct",
      url: "https://www.deltaconnected.com/arcdps/x64/d3d11.dll",
      checksumUrl: "https://www.deltaconnected.com/arcdps/x64/d3d11.dll.md5sum",
      fileName: "d3d11.dll",
    },
    requires: [],
    conflictsWith: [],
    preservePaths: ["addons/arcdps/"],
    notes:
      "Installs as d3d11.dll in standalone mode or addons/arcdps.dll in Nexus mode.",
  },
  {
    id: "arcdps-bhud",
    name: "arcdps-bhud",
    description:
      "Rust plugin using the ArcDPS Combat API to expose live combat data to Blish HUD modules.",
    category: "plugin",
    homepage: "https://github.com/blish-hud/arcdps-bhud",
    source: {
      type: "github-release",
      repo: "blish-hud/arcdps-bhud",
      assetPattern: "msvc.*\\.(dll|zip)$",
      fallbackPattern: "\\.(dll|zip)$",
    },
    requires: ["arcdps"],
    conflictsWith: [],
    preservePaths: [],
    notes: "Extracted as arcdps_bhud.dll into your ArcDPS plugin directory.",
  },
  {
    id: "blish-hud",
    name: "Blish HUD",
    description:
      "External transparent overlay framework for Guild Wars 2 with an in-game module store (markers, timers, utilities).",
    category: "overlay",
    homepage: "https://blishhud.com/",
    source: {
      type: "github-release",
      repo: "blish-hud/Blish-HUD",
      assetPattern: "Blish\\.HUD.*\\.zip$",
      fallbackPattern: "\\.zip$",
    },
    requires: [],
    conflictsWith: [],
    preservePaths: ["Settings/", "modules/"],
    executableName: "Blish HUD.exe",
    defaultFolderName: "Blish-HUD",
    notes:
      "Runs outside the GW2 process via MumbleLink. Existing modules and settings are kept on update.",
  },
  {
    id: "gw2taco",
    name: "GW2TacO",
    description:
      "Standalone Tactical Overlay for Guild Wars 2 with 3D markers, trails, and event timers.",
    category: "overlay",
    homepage: "https://github.com/BoyC/GW2TacO",
    source: {
      type: "github-release",
      repo: "BoyC/GW2TacO",
      assetPattern: "GW2TacO.*\\.zip$",
      fallbackPattern: "\\.zip$",
    },
    requires: [],
    conflictsWith: [],
    preservePaths: [
      "POIs/",
      "UI.xml",
      "UI_small.css",
      "UI_normal.css",
      "UI_large.css",
      "UI_larger.css",
      "config.xml",
      "activationdata.xml",
    ],
    executableName: "GW2TacO.exe",
    defaultFolderName: "GW2TacO",
    notes:
      "Upstream is infrequently updated (latest 067.3705r). Updates preserve POIs/ and customized UI XML/CSS files.",
  },
];

export const ADDON_IDS: AddonId[] = ADDON_CATALOG.map((item) => item.id);

export function getAddonManifest(addonId: AddonId): AddonManifest {
  const found = ADDON_CATALOG.find((item) => item.id === addonId);
  if (!found) {
    throw new Error(`Unknown addon manifest: ${addonId}`);
  }
  return found;
}
