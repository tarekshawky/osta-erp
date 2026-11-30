// The sections of the homepage design (below the Mascot hero). One block type with a "kind", so each section is an ordinary
// block: it is reordered, hidden, previewed and published like any other. Prices, packages, areas, offices, review counts and
// articles are never typed here; the website reads them from their own screens.
export const HOME_KINDS = ["trust", "services", "steps", "plans", "why", "areas", "reviews", "brands", "guides", "faq", "cta"] as const;
export type HomeKind = (typeof HOME_KINDS)[number];

const bi = (en: string, ar: string) => ({ en, ar });
const item = (icon: string, te: string, ta: string, xe = "", xa = "") => ({ icon, title: bi(te, ta), text: bi(xe, xa) });

export const homeEmpty = () => ({
  kind: "trust" as HomeKind, theme: "dark", heading: bi("", ""), subtitle: bi("", ""), items: [] as ReturnType<typeof item>[],
  figures: [] as { value: string; label: { en: string; ar: string }; source: string }[], reviews: [] as unknown[],
  slugs: "", count: 8, googleFigures: "yes", reviewsBranch: "ajman",
  buttons: [] as { label: { en: string; ar: string }; url: string }[], planButton: bi("Choose plan", "اختر الباقة"), planLink: "/annual-home-maintenance-packages",
  whatsappButton: "yes", whatsappLabel: bi("WhatsApp", "واتساب"), mascotUrl: "", mascotAlt: bi("The OSTA Services mascot giving a thumbs-up", "شخصية خدمات آسطا ترفع إبهامها"),
});

export type HomePreset = { kind: HomeKind; name: string; description: string; icon: string; props: Record<string, unknown> };

// Starting text from the design. Claims a business has to be able to prove (same-day service, a warranty length, customer
// numbers) are left for the owner to add.
export const HOME_PRESETS: HomePreset[] = [
  { kind: "trust", name: "Homepage: trust row", description: "Four short reasons to trust you, in one row.", icon: "ShieldCheck", props: { items: [
    item("UserCheck", "Trained technicians", "فنيون مدربون", "Our own service team", "فريق الخدمة الخاص بنا"),
    item("Receipt", "Clear pricing", "أسعار واضحة", "You see the price before work starts", "تعرف السعر قبل بدء العمل"),
    item("ShieldCheck", "Written warranty", "ضمان مكتوب", "As set out in our warranty policy", "حسب سياسة الضمان لدينا"),
    item("MessageCircle", "English and Arabic", "بالعربية والإنجليزية", "Talk to us in either language", "تواصل معنا بأي من اللغتين"),
  ] } },
  { kind: "services", name: "Homepage: our services", description: "Service cards with starting prices, from Website services.", icon: "Wrench", props: { heading: bi("Our services", "خدماتنا"), subtitle: bi("Everything for your AC and your home", "كل ما يحتاجه مكيفك ومنزلك"), count: 8 } },
  { kind: "steps", name: "Homepage: how it works", description: "Four numbered steps.", icon: "ListOrdered", props: { heading: bi("How it works", "كيف نعمل"), subtitle: bi("Four simple steps", "أربع خطوات بسيطة"), items: [
    item("Smartphone", "Book online or on WhatsApp", "احجز من الموقع أو على واتساب", "Choose the service, area and time.", "اختر الخدمة والمنطقة والوقت."),
    item("Receipt", "Get a clear price", "تعرف على السعر", "You see the price before any work starts.", "ترى السعر قبل بدء أي عمل."),
    item("Wrench", "The technician arrives", "يصل الفني", "Our technician does the work.", "يقوم الفني بالعمل."),
    item("FileCheck", "Invoice and warranty", "الفاتورة والضمان", "You get an invoice and the warranty terms.", "تستلم الفاتورة وشروط الضمان."),
  ] } },
  { kind: "plans", name: "Homepage: annual plans", description: "The home maintenance packages with their prices, from Maintenance packages.", icon: "Package", props: { heading: bi("Annual maintenance plans", "باقات الصيانة السنوية"), subtitle: bi("Choose a plan and stop worrying about your AC", "اختر باقة وارتح من القلق على مكيفك"), count: 4 } },
  { kind: "why", name: "Homepage: why us", description: "Four reasons and your real figures.", icon: "Award", props: { heading: bi("Why Osta Services", "لماذا خدمات آسطا"), subtitle: bi("Clear prices, trained people, written warranty", "أسعار واضحة وفنيون مدربون وضمان مكتوب"), items: [
    item("Receipt", "A clear price before work starts", "سعر واضح قبل بدء العمل", "No surprises when the job is done.", "لا مفاجآت بعد انتهاء العمل."),
    item("MessageCircle", "English and Arabic support", "دعم بالعربية والإنجليزية", "On WhatsApp, by phone or by email.", "على واتساب أو بالهاتف أو بالبريد."),
    item("MapPinned", "Offices across the UAE", "مكاتب في أنحاء الإمارات", "See the areas we cover below.", "شاهد المناطق التي نغطيها بالأسفل."),
    item("ShieldCheck", "Warranty on eligible repairs", "ضمان على الإصلاحات المشمولة", "Written terms in our warranty policy.", "شروط مكتوبة في سياسة الضمان."),
  ] } },
  { kind: "areas", name: "Homepage: areas we cover", description: "Your service areas and offices, from Service areas and Locations.", icon: "MapPin", props: { heading: bi("Areas we cover", "المناطق التي نغطيها"), subtitle: bi("Our areas across the UAE and our offices", "مناطقنا في الإمارات ومكاتبنا") } },
  { kind: "reviews", name: "Homepage: what customers say", description: "Real reviews you add, each with the customer's consent. Hidden until there is one.", icon: "MessagesSquare", props: { heading: bi("What customers say", "ماذا يقول عملاؤنا"), subtitle: bi("Reviews from real customers", "تقييمات من عملاء حقيقيين") } },
  { kind: "brands", name: "Homepage: brands we service", description: "Brand names in a row.", icon: "Tag", props: { heading: bi("Brands we service", "الماركات التي نخدمها"), subtitle: bi("", ""), items: ["Daikin", "LG", "Panasonic", "Sharp", "Carrier", "Mitsubishi", "O General"].map((n) => item("", n, n)) } },
  { kind: "guides", name: "Homepage: guides", description: "Your latest blog articles.", icon: "Newspaper", props: { heading: bi("Guides from our technicians", "أدلة من فنيينا"), subtitle: bi("Short, practical answers", "إجابات قصيرة وعملية"), count: 3 } },
  { kind: "faq", name: "Homepage: questions", description: "Common questions and answers.", icon: "HelpCircle", props: { heading: bi("Questions people ask", "أسئلة يطرحها العملاء"), subtitle: bi("Quick answers before you book", "إجابات سريعة قبل الحجز"), items: [
    item("", "Which areas does Osta cover?", "ما المناطق التي تغطيها آسطا؟", "Dubai, Abu Dhabi, Sharjah, Ajman, Al Ain, Ras Al Khaimah, Umm Al Quwain and Fujairah.", "دبي وأبوظبي والشارقة وعجمان والعين ورأس الخيمة وأم القيوين والفجيرة."),
    item("", "How do I book?", "كيف أحجز؟", "Book online on this website or message us on WhatsApp.", "احجز من هذا الموقع أو راسلنا على واتساب."),
    item("", "Is there a warranty?", "هل يوجد ضمان؟", "Yes, on eligible work. The terms are in our [Service Warranty Policy](/policies/service-warranty).", "نعم على الأعمال المشمولة. الشروط في [سياسة ضمان الخدمة](/policies/service-warranty)."),
    item("", "Do you offer annual plans?", "هل توجد باقات سنوية؟", "Yes. See the annual maintenance plans above for what each one includes.", "نعم. راجع باقات الصيانة السنوية بالأعلى لمعرفة ما تشمله كل باقة."),
  ] } },
  { kind: "cta", name: "Homepage: final call to action", description: "A large blue panel with two buttons and the mascot.", icon: "Megaphone", props: { heading: bi("Book your AC service today", "احجز خدمة مكيفك اليوم"), subtitle: bi("A clear price before work starts. We fix, you rest.", "سعر واضح قبل بدء العمل. نصلّح وأنت ترتاح."), buttons: [{ label: bi("Book a Service", "احجز خدمة"), url: "/pricing" }] } },
];

// "Homepage: our services" and so on, so the eleven sections can be told apart in lists.
export const blockName = (b: { type: string; props: Record<string, unknown> }, fallback: string) => (b.type === "homeSection" ? HOME_PRESETS.find((p) => p.kind === b.props.kind)?.name ?? fallback : fallback);

export const homePresetProps = (kind: HomeKind) => ({ ...homeEmpty(), ...structuredClone(HOME_PRESETS.find((p) => p.kind === kind)!.props), kind });
