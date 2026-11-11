/**
 * Sample "Facebook Page" photo feed used by demo mode.
 * In production this data comes from `backend/ingest/fb_ingest.py`
 * (Graph API: /{page-id}/photos?fields=images,link,name,created_time).
 */
export const DEMO_PAGE_ID = "gotcha.demo.page";

const px = (id: number, ext = "jpeg") =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.${ext}?auto=compress&cs=tinysrgb&w=640`;

export const DEMO_PHOTOS: {
  fbPhotoId: string;
  imageUrl: string;
  postUrl: string;
  caption: string;
  postedAt: string;
}[] = [
  { fbPhotoId: "9181434", imageUrl: px(9181434), postUrl: "https://www.pexels.com/photo/9181434/", caption: "Gotcha Street Portrait Series #01", postedAt: "2025-11-02T09:15:00Z" },
  { fbPhotoId: "6471976", imageUrl: px(6471976), postUrl: "https://www.pexels.com/photo/6471976/", caption: "Old Quarter faces – ตอนที่ 2", postedAt: "2025-11-05T12:40:00Z" },
  { fbPhotoId: "30124371", imageUrl: px(30124371), postUrl: "https://www.pexels.com/photo/30124371/", caption: "Monochrome Monday 🖤", postedAt: "2025-11-10T08:00:00Z" },
  { fbPhotoId: "33680674", imageUrl: px(33680674), postUrl: "https://www.pexels.com/photo/33680674/", caption: "Community meetup – ขอบคุณทุกคนที่มาร่วมงาน", postedAt: "2025-11-14T17:30:00Z" },
  { fbPhotoId: "4440026", imageUrl: px(4440026, "png"), postUrl: "https://www.pexels.com/photo/4440026/", caption: "Portrait workshop day 1", postedAt: "2025-11-20T10:05:00Z" },
  { fbPhotoId: "34724538", imageUrl: px(34724538), postUrl: "https://www.pexels.com/photo/34724538/", caption: "Portrait workshop day 2", postedAt: "2025-11-21T10:05:00Z" },
  { fbPhotoId: "15060777", imageUrl: px(15060777), postUrl: "https://www.pexels.com/photo/15060777/", caption: "Hoan Kiem evening walk", postedAt: "2025-12-01T18:20:00Z" },
  { fbPhotoId: "10025065", imageUrl: px(10025065), postUrl: "https://www.pexels.com/photo/10025065/", caption: "Smiles of Gotcha 😊", postedAt: "2025-12-03T09:00:00Z" },
  { fbPhotoId: "35888229", imageUrl: px(35888229, "png"), postUrl: "https://www.pexels.com/photo/35888229/", caption: "Winter hoodie season", postedAt: "2025-12-12T14:45:00Z" },
  { fbPhotoId: "10147223", imageUrl: px(10147223), postUrl: "https://www.pexels.com/photo/10147223/", caption: "Street Portrait Series #07", postedAt: "2025-12-15T11:10:00Z" },
  { fbPhotoId: "37038761", imageUrl: px(37038761), postUrl: "https://www.pexels.com/photo/37038761/", caption: "Tết festival preparations 🎉", postedAt: "2026-01-08T13:00:00Z" },
  { fbPhotoId: "7015789", imageUrl: px(7015789), postUrl: "https://www.pexels.com/photo/7015789/", caption: "Studio session – warm tones", postedAt: "2026-01-12T16:00:00Z" },
  { fbPhotoId: "31951220", imageUrl: px(31951220), postUrl: "https://www.pexels.com/photo/31951220/", caption: "Cultural day at the office", postedAt: "2026-01-18T10:30:00Z" },
  { fbPhotoId: "16111407", imageUrl: px(16111407), postUrl: "https://www.pexels.com/photo/16111407/", caption: "Colour festival 🎨", postedAt: "2026-02-02T09:45:00Z" },
  { fbPhotoId: "16111400", imageUrl: px(16111400), postUrl: "https://www.pexels.com/photo/16111400/", caption: "Colour festival 🎨 (2)", postedAt: "2026-02-02T09:50:00Z" },
  { fbPhotoId: "24374974", imageUrl: px(24374974), postUrl: "https://www.pexels.com/photo/24374974/", caption: "Elders of the village", postedAt: "2026-02-10T07:20:00Z" },
  { fbPhotoId: "37938577", imageUrl: px(37938577), postUrl: "https://www.pexels.com/photo/37938577/", caption: "Red & gold – Lunar New Year", postedAt: "2026-02-17T12:00:00Z" },
  { fbPhotoId: "33811033", imageUrl: px(33811033), postUrl: "https://www.pexels.com/photo/33811033/", caption: "Celebration night 🎊", postedAt: "2026-02-22T20:15:00Z" },
];
