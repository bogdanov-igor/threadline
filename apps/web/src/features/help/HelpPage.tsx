// Страницы зоны «Справка». Оболочки: содержания, которого ещё нет, не придумываем. Открываются без данных проектов и к хранилищу не обращаются.
// «О Threadline»: знак и обещание, версия и ссылки, что это, зачем, для кого и кто делал; «Титры»: те же авторы и благодарности,
// ссылок на страницу нет. «Обучение» живёт в оболочке документации (features/docs).
import { ArrowLeft, BookOpen, ExternalLink, MessageSquareWarning, MonitorDown, Scale, ScanSearch, Target, Users, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { ThreadlineMark } from '@/components/shell/Logo.tsx';
import { ContentPage } from '@/components/shell/Page.tsx';
import { Button } from '@/components/ui/button.tsx';
import { useMasksOff } from '@/features/auth/access.tsx';
import { GITHUB_REPO, useReportRoute } from '@/features/report/route.ts';
import { ReportSlot } from '@/features/report/slot.tsx';
import { BuildLine } from '@/lib/build-line.tsx';
import { cn } from '@/lib/utils.ts';
import bogdanov from './credits/bogdanov.webp';
import ivanov from './credits/ivanov.webp';

export type HelpPageName = 'about' | 'credits';

/** Приложение для компьютера: отдельный репозиторий того же автора. */
const DESKTOP_REPO = 'https://github.com/bogdanov-igor/threadline-desktop';

function ToSearch() {
  const { t } = useTranslation();
  return (
    <Link
      to="/"
      className="-ml-1.5 inline-flex h-8 items-center gap-1.5 self-start rounded-[var(--radius-control)] px-1.5 text-[13.5px] font-medium text-foreground-2 hover:bg-sunk"
      data-testid="help-to-search"
    >
      <ArrowLeft className="size-4 shrink-0" aria-hidden />
      {t('help.toSearch')}
    </Link>
  );
}

const BLOCKS: readonly { key: 'what' | 'why' | 'whom'; icon: LucideIcon }[] = [
  { key: 'what', icon: ScanSearch },
  { key: 'why', icon: Target },
  { key: 'whom', icon: Users },
];

// Авторы с фото и ролью; остальные в «Благодарностях», только имя.
const AUTHORS = [
  { id: 'ivanov', photo: ivanov },
  { id: 'bogdanov', photo: bogdanov },
] as const;
const THANKS = ['anvarov', 'fomenko', 'akmalov'] as const;

const SECTION_TITLE = 'text-[17px] leading-6 font-semibold tracking-[-0.01em] text-heading';
const CARD = 'rounded-[16px] border border-border bg-card';

/** Знак GitHub (Octicons, MIT): ссылка на репозиторий узнаётся по нему. Своих картинок страница не грузит. */
function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/** Ссылка-кнопка под названием. Внешняя открывается в новой вкладке, в окне приложения — в браузере. */
function HeroLink({ href, to, icon, testId, children }: { href?: string; to?: string; icon: ReactNode; testId: string; children: ReactNode }) {
  const cls = 'h-9 gap-2 px-3.5 text-[13.5px] [&_svg]:text-muted-foreground';
  return (
    <Button asChild variant="secondary" className={cls}>
      {to ? (
        <Link to={to} data-testid={testId}>
          {icon}
          {children}
        </Link>
      ) : (
        <a href={href} target="_blank" rel="noopener noreferrer" data-testid={testId}>
          {icon}
          {children}
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      )}
    </Button>
  );
}

/** Авторы карточками с фото и ролью, рядом благодарности; в узкой колонке «Титров» благодарности ниже. На «О Threadline» и в «Титрах» один блок. */
function Team({ id, testId, stacked = false }: { id: string; testId?: string; stacked?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn('grid gap-x-6 gap-y-8', !stacked && 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')} data-testid={testId}>
      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
        <h2 id={id} className={SECTION_TITLE}>
          {t('help.creditsPage.lead')}
        </h2>
        <ul className="grid flex-1 gap-4 sm:grid-cols-2">
          {AUTHORS.map(({ id: person, photo }) => (
            <li key={person} className={cn(CARD, 'flex min-w-0 items-center gap-4 p-5')} data-testid="credits-person">
              <img src={photo} alt="" width={80} height={80} className="size-20 shrink-0 rounded-full object-cover shadow-[0_0_0_1px_var(--color-border),0_0_0_4px_var(--color-sub)]" />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-[16px] leading-[22px] font-semibold text-heading">{t(`help.creditsPage.people.${person}.name`)}</span>
                <span className="text-[13.5px] leading-5 text-muted-foreground">{t(`help.creditsPage.people.${person}.role`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby={`${id}-thanks`} className="flex min-w-0 flex-col gap-4">
        <h2 id={`${id}-thanks`} className={SECTION_TITLE}>
          {t('help.creditsPage.thanks.title')}
        </h2>
        <ul className={cn(CARD, 'grid flex-1 content-center gap-3 p-5', stacked ? 'sm:grid-cols-3' : 'sm:max-lg:grid-cols-3')}>
          {THANKS.map((person) => (
            <li
              key={person}
              className="flex items-center gap-3 text-[14px] leading-5 text-heading before:size-1.5 before:shrink-0 before:rounded-full before:bg-primary before:content-['']"
              data-testid="credits-thanks"
            >
              {t(`help.creditsPage.thanks.people.${person}`)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** «Сообщить о проблеме» внизу страницы, той же дорогой, что пункт меню «Справка». Вести некуда — строки нет. */
function Feedback() {
  const { t } = useTranslation();
  const route = useReportRoute();
  const [report, setReport] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!route) return null;
  const label = t(route.kind === 'github' ? 'help.aboutPage.reportGithub' : route.kind === 'contact' ? 'help.aboutPage.reportContact' : 'help.aboutPage.report');
  return (
    <section className={cn(CARD, 'flex flex-wrap items-center gap-x-4 gap-y-3 bg-sub px-5 py-4')} data-testid="about-feedback">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-card text-foreground-2 shadow-[inset_0_0_0_1px_var(--color-border)]">
        <MessageSquareWarning className="size-[18px]" />
      </span>
      <p className="min-w-[200px] flex-1 text-[14px] leading-[22px] text-foreground-2">{t('help.aboutPage.feedback')}</p>
      {route.kind === 'contact' ? (
        <Button asChild variant="secondary" className="h-9 px-3.5 text-[13.5px]">
          <a href={route.url} target="_blank" rel="noopener noreferrer" data-testid="about-report" data-route="contact">
            {label}
            <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden />
          </a>
        </Button>
      ) : (
        <Button
          ref={button}
          variant="secondary"
          className="h-9 px-3.5 text-[13.5px]"
          onClick={() => {
            setEverOpened(true);
            setReport(true);
          }}
          data-testid="about-report"
          data-route={route.kind}
        >
          {label}
        </Button>
      )}
      {everOpened && route.kind !== 'contact' && <ReportSlot open={report} onOpenChange={setReport} returnFocus={button} mode={route.kind} />}
    </section>
  );
}

function AboutPage() {
  const { t } = useTranslation();
  // В окне приложения ссылка на приложение не нужна: оно уже открыто.
  const inApp = useMasksOff();
  return (
    <ContentPage className="flex flex-col gap-8 lg:gap-10" data-testid="help-page-about">
      <ToSearch />
      {/* Главное посередине: знак, название, обещание одной строкой, версия и ссылки. */}
      <header className="relative -mt-2 overflow-hidden rounded-[24px] border border-border bg-sub px-6 py-12 text-center sm:px-10 lg:py-16" data-testid="about-hero">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--dot)_1.2px,transparent_1.2px)] [mask-image:radial-gradient(ellipse_60%_80%_at_50%_0%,#000_25%,transparent_80%)] bg-[length:18px_18px]" />
        <div className="relative mx-auto flex max-w-[880px] flex-col items-center">
          <span className="flex size-[72px] items-center justify-center rounded-[20px] border border-border bg-card shadow-[0_1px_2px_rgb(0_39_100/0.06),0_12px_32px_-16px_rgb(0_39_100/0.25)] dark:shadow-none">
            <ThreadlineMark className="size-11" />
          </span>
          <h1 lang="en" className="mt-6 text-[36px] leading-[44px] font-bold tracking-[-0.03em] text-heading lg:text-[44px] lg:leading-[52px]">
            {t('app.name')}
          </h1>
          <p className="mt-3 max-w-[56ch] text-[16px] leading-[26px] text-balance text-foreground-2 lg:text-[18px] lg:leading-[28px]">{t('help.aboutPage.lead')}</p>
          <BuildLine strings="help.aboutPage" testId="about-version" className="mt-5 inline-flex h-7 items-center rounded-full bg-card px-3 text-[12.5px] text-muted-foreground tabular-nums shadow-[inset_0_0_0_1px_var(--color-border)]" />
          <nav aria-label={t('help.aboutPage.links.label')} className="mt-7 flex flex-wrap justify-center gap-2.5" data-testid="about-links">
            <HeroLink href={GITHUB_REPO} icon={<GitHubMark className="size-4" />} testId="about-github">
              {t('help.aboutPage.links.github')}
            </HeroLink>
            <HeroLink to="/docs" icon={<BookOpen aria-hidden />} testId="about-docs">
              {t('help.aboutPage.links.docs')}
            </HeroLink>
            <HeroLink href={`${GITHUB_REPO}/blob/main/LICENSE`} icon={<Scale aria-hidden />} testId="about-license">
              {t('help.aboutPage.links.license')}
            </HeroLink>
            {!inApp && (
              <HeroLink href={DESKTOP_REPO} icon={<MonitorDown aria-hidden />} testId="about-desktop">
                {t('help.aboutPage.links.desktop')}
              </HeroLink>
            )}
          </nav>
        </div>
      </header>
      {/* Что это, зачем, для кого: три коротких ответа рядом, текст не шире удобной строки. */}
      <div className="grid gap-4 md:grid-cols-3">
        {BLOCKS.map(({ key, icon: Icon }) => (
          <section key={key} className={cn(CARD, 'flex flex-col gap-3 p-6')} data-testid={`about-${key}`}>
            <span aria-hidden className="flex size-10 items-center justify-center rounded-[11px] border border-accent-line/60 bg-accent text-primary">
              <Icon className="size-5" />
            </span>
            <h2 className={SECTION_TITLE}>{t(`help.aboutPage.${key}.title`)}</h2>
            <p className="max-w-[65ch] text-[14.5px] leading-[23px] text-foreground-2">{t(`help.aboutPage.${key}.text`)}</p>
          </section>
        ))}
      </div>
      <Team id="about-team-title" testId="about-team" />
      <Feedback />
    </ContentPage>
  );
}

// Бегущий текст «Титров» в духе «Звёздных войн»: плоскость наклонена и уходит вверх к горизонту.
const CRAWL_CSS = `
@keyframes threadline-crawl { from { transform: rotateX(28deg) translateY(0) } to { transform: rotateX(28deg) translateY(calc(-100% - 160vh)) } }
`;

/** Поверх обычной страницы: экранный диктор читает её, а не бегущий текст. Нажатие, Escape или конец текста — обычная страница. */
function Crawl({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDone();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);
  return (
    <div
      aria-hidden
      data-testid="credits-crawl"
      onClick={onDone}
      className="fixed inset-x-0 top-[56px] bottom-0 z-30 cursor-pointer overflow-hidden bg-black"
      style={{ perspective: '360px', perspectiveOrigin: '50% 20%' }}
    >
      <style>{CRAWL_CSS}</style>
      <div
        onAnimationEnd={onDone}
        className="absolute top-full left-1/2 w-[min(88vw,640px)] -translate-x-1/2 text-center font-bold text-[#ffe81f]"
        style={{ transformOrigin: '50% 0%', animation: 'threadline-crawl 26s linear forwards' }}
      >
        <p className="mb-16 text-[22px] leading-8 font-normal text-[#4bd5ee]">{t('help.creditsPage.crawlIntro')}</p>
        <p lang="en" className="text-[64px] leading-[72px] tracking-[0.08em] uppercase">
          {t('app.name')}
        </p>
        <p className="mt-4 mb-14 text-[30px] leading-10 tracking-[0.12em] uppercase">{t('help.credits')}</p>
        <p className="mb-10 text-[26px] leading-9">{t('help.creditsPage.lead')}</p>
        {AUTHORS.map(({ id }) => (
          <div key={id} className="mb-12">
            <p className="text-[20px] leading-7 font-normal tracking-[0.04em] uppercase opacity-90">{t(`help.creditsPage.people.${id}.role`)}</p>
            <p className="text-[34px] leading-[44px]">{t(`help.creditsPage.people.${id}.name`)}</p>
          </div>
        ))}
        <p className="mt-16 mb-10 text-[26px] leading-9">{t('help.creditsPage.thanks.title')}</p>
        {THANKS.map((id) => (
          <p key={id} className="mb-6 text-[30px] leading-10">
            {t(`help.creditsPage.thanks.people.${id}`)}
          </p>
        ))}
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[38%] bg-gradient-to-b from-black to-transparent" />
    </div>
  );
}

function CreditsPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [crawl, setCrawl] = useState(false);
  // Семь нажатий на логотип приносят знак в состоянии перехода. Знак снимается сразу: перезагрузка и «назад» дают обычную страницу.
  const asked = (location.state as { crawl?: unknown } | null)?.crawl === true;
  useEffect(() => {
    if (!asked) return;
    setCrawl(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    void navigate(location.pathname, { replace: true, state: null });
  }, [asked, navigate, location.pathname]);
  return (
    <ContentPage narrow className="flex flex-col" data-testid="help-page-credits">
      {crawl && <Crawl onDone={() => setCrawl(false)} />}
      {/* Поисковикам страница закрыта; React поднимает метку в head сам. */}
      <meta name="robots" content="noindex, nofollow" />
      <ToSearch />
      <div className="mt-4 flex flex-col gap-8">
        <div className="flex items-start gap-5">
          <ThreadlineMark className="size-14" />
          <div className="min-w-0">
            <h1 className="text-[28px] leading-9 font-bold tracking-[-0.02em] text-heading">
              {t('help.credits')}
            </h1>
            <p lang="en" className="text-[14px] leading-5 text-muted-foreground">
              {t('app.name')}
            </p>
          </div>
        </div>
        <Team id="credits-lead" stacked />
      </div>
    </ContentPage>
  );
}

export default function HelpPage({ page }: { page: HelpPageName }) {
  if (page === 'about') return <AboutPage />;
  return <CreditsPage />;
}
