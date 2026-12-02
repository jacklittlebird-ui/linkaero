import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Landmark, Calendar, MapPin, Clock, ShieldCheck, Building2, FileText, Eye, Receipt, CreditCard, Calculator, Shield, Activity, ImageIcon, Check } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useChannel, CHANNEL_LABELS, type Channel } from "@/contexts/ChannelContext";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import welcomeBgSky from "@/assets/welcome-bg-sky.jpg";
import welcomeBgMisty from "@/assets/welcome-bg-misty.jpg";
import welcomeBgForest from "@/assets/welcome-bg-forest.jpg";
import welcomeBgMountains from "@/assets/welcome-bg-mountains.jpg";

type WelcomeBgKey = "sky" | "misty" | "forest" | "mountains";
const WELCOME_BACKGROUNDS: { key: WelcomeBgKey; label: string; src: string }[] = [
  { key: "sky", label: "Sky", src: welcomeBgSky },
  { key: "misty", label: "Misty", src: welcomeBgMisty },
  { key: "forest", label: "Forest", src: welcomeBgForest },
  { key: "mountains", label: "Mountains", src: welcomeBgMountains },
];
const WELCOME_BG_STORAGE_KEY = "oneops.welcomeBgChoice";

const CHANNEL_ICONS: Record<Channel, React.ReactNode> = {
  treasury: <Landmark size={16} />,
  clearance: <ShieldCheck size={20} />,
  station: <Building2 size={20} />,
  contracts: <FileText size={20} />,
  operations: <Eye size={20} />,
  receivables: <Receipt size={20} />,
  payables: <CreditCard size={20} />,
  general_accounts: <Calculator size={20} />,
  admin: <Shield size={20} />,
};

export default function WelcomeBanner({ channel }: { channel?: Channel }) {
  const { user } = useAuth();
  const { activeChannel: currentChannel } = useChannel();
  const activeChannel = channel ?? currentChannel;
  const { i18n } = useTranslation();
  const isArabic = i18n.language.startsWith("ar");
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const greeting = isArabic ? "مرحباً" : today.getHours() < 12 ? "Good Morning" : today.getHours() < 17 ? "Good Afternoon" : "Good Evening";

  const { data: profile } = useQuery({
    queryKey: ["dash_profile", user?.id],
    queryFn: async () => {
      if (!user) return null;
      const { data } = await supabase.from("profiles").select("full_name, station").eq("user_id", user.id).maybeSingle();
      return data;
    },
    enabled: !!user,
  });

  const displayName = profile?.full_name?.split(" ")[0] || (isArabic ? "بك" : "there");

  // Persisted welcome-card background choice (defaults to "sky").
  const [bgKey, setBgKey] = useState<WelcomeBgKey>(() => {
    if (typeof window === "undefined") return "sky";
    const saved = window.localStorage.getItem(WELCOME_BG_STORAGE_KEY) as WelcomeBgKey | null;
    return saved && WELCOME_BACKGROUNDS.some((b) => b.key === saved) ? saved : "sky";
  });
  const activeBg = WELCOME_BACKGROUNDS.find((b) => b.key === bgKey) ?? WELCOME_BACKGROUNDS[0];

  // Preload the active welcome background as early as possible (before <img>
  // mounts) so the browser parallelizes the fetch with React render & queries.
  useEffect(() => {
    const id = "welcome-bg-preload";
    document.getElementById(id)?.remove();
    const link = document.createElement("link");
    link.id = id;
    link.rel = "preload";
    link.as = "image";
    link.href = activeBg.src;
    (link as HTMLLinkElement & { fetchPriority?: string }).fetchPriority = "high";
    document.head.appendChild(link);
  }, [activeBg.src]);

  const handleBgChange = (key: WelcomeBgKey) => {
    setBgKey(key);
    try { window.localStorage.setItem(WELCOME_BG_STORAGE_KEY, key); } catch { /* ignore */ }
  };

  return (
      <div className="relative overflow-hidden rounded-lg p-4 md:p-6 text-foreground border isolate">
        {/* Real <img> instead of CSS background so the browser can prioritize
            it (fetchpriority=high) and decode async without blocking paint. */}
        <img
          key={activeBg.src}
          src={activeBg.src}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding="async"
          width={1600}
          height={427}
          className="absolute inset-0 -z-10 h-full w-full object-cover transition-opacity duration-300"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-background/85 via-background/60 to-background/30" />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl md:text-2xl font-bold">{greeting}, {displayName} 👋</h1>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={isArabic ? "تغيير خلفية الترحيب" : "Change welcome background"}
                  className="ms-auto inline-flex items-center gap-1.5 text-xs bg-background/70 backdrop-blur hover:bg-background/90 px-2.5 py-1.5 rounded-full font-medium border transition-colors"
                >
                  <ImageIcon size={12} />
                  <span className="hidden sm:inline">{isArabic ? "الخلفية" : "Background"}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-2">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-semibold px-2 pt-1 pb-2">
                  {isArabic ? "خلفية الترحيب" : "Welcome background"}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {WELCOME_BACKGROUNDS.map((bg) => {
                    const selected = bg.key === bgKey;
                    return (
                      <Button
                        key={bg.key}
                        variant="ghost"
                        type="button"
                        onClick={() => handleBgChange(bg.key)}
                        className={`relative h-auto p-0 overflow-hidden rounded-md border-2 aspect-[16/9] group transition-all ${
                          selected ? "border-primary ring-2 ring-primary/30" : "border-border hover:border-primary/50"
                        }`}
                        aria-pressed={selected}
                      >
                        <img
                          src={bg.src}
                          alt={bg.label}
                          loading="lazy"
                          decoding="async"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                        <span className="absolute inset-x-0 bottom-0 bg-background/80 backdrop-blur-sm text-[10px] font-semibold py-0.5 text-center">
                          {bg.label}
                        </span>
                        {selected && (
                          <span className="absolute top-1 end-1 bg-primary text-primary-foreground rounded-full p-0.5">
                            <Check size={10} />
                          </span>
                        )}
                      </Button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
            <span className="flex items-center gap-1.5 text-xs bg-background/70 backdrop-blur px-3 py-1.5 rounded-full font-semibold border">
              {CHANNEL_ICONS[activeChannel]}
              {activeChannel === "treasury" && isArabic ? "الخزينة" : CHANNEL_LABELS[activeChannel]}
            </span>
          </div>
          <p className="text-muted-foreground text-xs md:text-sm mt-1 flex items-center gap-2">
            <Calendar size={14} />
            <span dir="ltr">{today.toLocaleDateString("en-GB", { year: "numeric", month: "2-digit", day: "2-digit" })}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2 md:gap-4 mt-3">
            <div className="flex items-center gap-1.5 text-xs bg-background/70 backdrop-blur px-2.5 py-1 rounded-full border">
              <MapPin size={12} /> {profile?.station || "CAI"}
            </div>
            <div className="flex items-center gap-1.5 text-xs bg-background/70 backdrop-blur px-2.5 py-1 rounded-full border">
              <Clock size={12} /> <span dir="ltr">{today.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs bg-success/20 text-success-foreground px-2.5 py-1 rounded-full border border-success/30">
              <Activity size={12} /> {isArabic ? "متصل" : "Online"}
            </div>
          </div>
        </div>
      </div>

  );
}
