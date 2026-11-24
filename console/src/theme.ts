import type { ThemeConfig } from "antd";

/** Brand colors: deep navy around the primary #102A6B. */
export const palette = {
  deep: "#061539",
  primary: "#102A6B",
  hover: "#24448F",
  sky: "#3D6CB8",
  selected: "#E7ECF6",
  primaryText: "#0E2763",
  ink: "#0F172A",
  text: "#475569",
  muted: "#64748B",
  faint: "#94A3B8",
  line: "#E4E8F0",
  canvas: "#F6F8FC",
  success: "#15803D",
  warning: "#B45309",
  danger: "#DC2626",
} as const;

export const brandGradient = `linear-gradient(115deg, ${palette.deep} 0%, ${palette.primary} 45%, ${palette.sky} 100%)`;

export const fonts = {
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  mono: '"JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace',
} as const;

export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: palette.primary, colorInfo: palette.primary, colorLink: palette.hover, colorLinkHover: palette.sky,
    colorSuccess: palette.success, colorWarning: palette.warning, colorError: palette.danger,
    // 成功提示用清爽的浅绿底，不用组件库从深绿推算出的灰绿。
    colorSuccessBg: "#ECFDF3", colorSuccessBorder: "#ABEFC6",
    colorText: palette.ink, colorTextSecondary: palette.muted, colorBorder: "#D5DBE6", colorBorderSecondary: palette.line,
    colorBgLayout: palette.canvas, borderRadius: 8, fontFamily: fonts.sans, fontFamilyCode: fonts.mono, fontSize: 14,
  },
  components: {
    Layout: { siderBg: "#FFFFFF", headerBg: "rgba(255,255,255,0.85)", bodyBg: palette.canvas },
    Menu: { itemSelectedBg: palette.selected, itemSelectedColor: palette.primaryText, itemHoverBg: "#F1F4FA", itemColor: palette.text,
      groupTitleColor: palette.faint, itemHeight: 40, itemBorderRadius: 8, itemMarginInline: 8, iconSize: 16, activeBarBorderWidth: 0 },
    Table: { headerBg: "#FAFBFD", headerColor: palette.muted, rowHoverBg: "#F3F6FB", borderColor: "#EEF1F6" },
    Button: { primaryShadow: "none", defaultShadow: "none" },
    Card: { headerFontSize: 15 },
  },
};
