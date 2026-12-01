// The admin's fonts, hosted in the project (src/fonts) so a build never depends on downloading them from Google.
import tajawalFont from "@/fonts/tajawal/tajawal.module.css";
import poppinsFont from "@/fonts/poppins/poppins.module.css";

export const tajawal = { className: tajawalFont.tajawal };

// The admin portal's Latin typeface (the approved design uses Poppins).
export const poppins = { className: poppinsFont.poppins };
