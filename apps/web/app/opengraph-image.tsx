import { ImageResponse } from "next/og";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const LOGO_DATA_URL = `data:image/png;base64,${readFileSync(join(process.cwd(), "public", "og-logo-128.png")).toString("base64")}`;

export const alt = "RaksHex: Spend Limits and Change Safety for Your APIs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: "#070A0F",
        color: "white",
        padding: "64px 72px",
        fontFamily: "Arial, sans-serif",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 460,
          height: 460,
          right: -120,
          top: -165,
          borderRadius: 230,
          background: "rgba(245, 182, 56,0.10)",
          border: "1px solid rgba(245, 182, 56,0.18)",
        }}
      />

      <div style={{ display: "flex", alignItems: "center", gap: 18, position: "relative" }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img src={LOGO_DATA_URL} width={58} height={58} style={{ borderRadius: 13 }} />
        <div style={{ display: "flex", alignItems: "baseline", fontSize: 34, fontWeight: 800, letterSpacing: -1.5 }}>
          <span>Raks</span>
          <span style={{ color: "#F5B638" }}>Hex</span>
        </div>
        <div
          style={{
            display: "flex",
            marginLeft: 12,
            border: "1px solid rgba(245, 182, 56,0.32)",
            borderRadius: 999,
            padding: "8px 14px",
            color: "#FFD27A",
            fontSize: 16,
          }}
        >
          PRIVATE BETA
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 22, position: "relative" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 64,
            lineHeight: 1.04,
            fontWeight: 800,
            letterSpacing: -3,
            maxWidth: 960,
          }}
        >
          <span>Spend limits and</span>
          <span style={{ color: "#F5B638" }}>change safety</span>
          <span>for the APIs you depend on.</span>
        </div>
        <div style={{ display: "flex", color: "#A7ADB7", fontSize: 24, lineHeight: 1.4, maxWidth: 960 }}>
          Budget Lock (private beta) · Self-Repair (prototype) · Leaked-key checks (in dev)
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", position: "relative" }}>
        <div style={{ display: "flex", gap: 24, color: "#8B939F", fontSize: 17 }}>
          <span>Budget Lock</span>
          <span>Self-Repair</span>
          <span>Leaked-key alerts</span>
        </div>
        <div style={{ display: "flex", color: "#F5B638", fontSize: 20, fontWeight: 700 }}>rakshex.in</div>
      </div>
    </div>,
    size,
  );
}
