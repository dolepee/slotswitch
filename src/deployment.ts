export const v5Enabled = import.meta.env?.VITE_SLOTSWITCH_V5 === "true";
export const v4Enabled = v5Enabled || import.meta.env?.VITE_SLOTSWITCH_V4 === "true";
export const v3Enabled = v4Enabled || import.meta.env?.VITE_SLOTSWITCH_V3 === "true";
