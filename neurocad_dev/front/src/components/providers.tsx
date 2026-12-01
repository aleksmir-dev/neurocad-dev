// Brand glyphs for the social buttons. Drawn as simple monochrome shapes on
// purpose: no external images, no tracking pixels, one visual language.
import type { ProviderName } from "@/lib/api";

type Props = { size?: number };

const box = (size: number) => ({ width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true });

export function YandexMark({ size = 16 }: Props) {
  return (
    <svg {...box(size)} fill="currentColor">
      <path d="M13.3 3.5h4.1V21h-3V13.2l-3.4 5.1H7.6l4-6.1c-1.9-.9-3.1-2.7-3.1-5.1 0-3.1 2.1-3.6 4.8-3.6Zm-.2 2.5c-1 0-1.6.4-1.6 2 0 1.6.6 2.2 1.6 2.2h.2V6h-.2Z" />
    </svg>
  );
}

export function VkMark({ size = 16 }: Props) {
  return (
    <svg {...box(size)} fill="currentColor">
      <path d="M9.1 7h2.4c.1 2 .8 3.6 1.6 4.6.8-1 1.5-2.6 1.6-4.6h2.4c-.2 2.1-.9 3.9-1.9 5 1 1.1 1.9 2.3 2.4 3.6h-2.5c-.3-.7-.8-1.4-1.4-2-.6.6-1 1.3-1.4 2H6.9c.5-1.3 1.4-2.5 2.4-3.6-1-1.1-1.7-2.9-1.9-5Z" />
    </svg>
  );
}

export function SberMark({ size = 16 }: Props) {
  return (
    <svg {...box(size)} fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M13.5 10.2h7.2" strokeLinecap="round" />
      <path d="M3.5 14.2h5.4l3-4h5.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.6 7.4h4.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MailRuMark({ size = 16 }: Props) {
  return (
    <svg {...box(size)} fill="currentColor">
      <path d="M4.6 6.4h2.9l3.3 6.2 3.2-6.2h3v12.2h-2.6v-7l-2.7 5.1h-1.8L7.2 11.6v7H4.6V6.4Z" />
      <circle cx="18.4" cy="7.4" r="1.6" />
    </svg>
  );
}

export function MaxMark({ size = 16 }: Props) {
  return (
    <svg {...box(size)} fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3.5" y="4.5" width="17" height="12.5" rx="2.5" />
      <path d="M8 17v3l3.2-3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7.5 9.5h9M7.5 12.5h5.5" strokeLinecap="round" />
    </svg>
  );
}

const MARKS: Record<ProviderName, (p: Props) => React.JSX.Element> = {
  yandex: YandexMark,
  vk: VkMark,
  sber: SberMark,
  mail: MailRuMark,
  max: MaxMark,
};

export function providerMark(provider: ProviderName, size = 16) {
  const Mark = MARKS[provider] ?? VkMark;
  return <Mark size={size} />;
}
