import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudHail,
  Droplets,
  Info,
  MoonStar,
  Sun,
  Sunset,
  type LucideIcon,
  CircleHelp,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  forecastUrl,
  weatherCredit,
  weatherLines,
  weatherLocation,
  weatherColors,
  type LocalWeatherProps,
  type WeatherIcon,
} from '@/lib/mapApps/localWeather'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { localWeatherAtom } from './state/web'

const symbols: Record<WeatherIcon, LucideIcon> = {
  sun: Sun,
  moon: MoonStar,
  partly: CloudSun,
  nightCloud: CloudMoon,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  sleet: CloudHail,
  snow: CloudSnow,
  storm: CloudLightning,
  unknown: CircleHelp,
}

function ConditionIcon({ icon, color, large = false }: { icon: WeatherIcon; color: string; large?: boolean }) {
  const Icon = symbols[icon]
  return <Icon aria-hidden color={color} className={large ? 'size-10' : 'size-5'} strokeWidth={large ? 1.7 : 2} />
}

function WeatherInfo() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="-mr-2 shrink-0" aria-label="Weather information">
          <Info className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Weather information"
        className="z-[1300] max-w-[min(17rem,90vw)] space-y-2 rounded-xl p-4 text-sm"
      >
        <a
          className="font-semibold underline underline-offset-2"
          href={weatherCredit.url}
          target="_blank"
          rel="noreferrer"
        >
          {weatherCredit.label}
        </a>
        <p className="text-xs leading-relaxed text-muted-foreground">{weatherCredit.note}</p>
        <a href={weatherCredit.licence} target="_blank" rel="noreferrer" className="text-xs underline">
          CC BY 4.0
        </a>
      </PopoverContent>
    </Popover>
  )
}

export function LocalWeather(props: LocalWeatherProps) {
  return (
    <ToolState>
      <Forecast {...props} />
    </ToolState>
  )
}

function Forecast(props: LocalWeatherProps) {
  const { data, error, retry } = useRead(localWeatherAtom(forecastUrl(props.at)))
  const info = data && weatherLines(data)
  const location = weatherLocation(props)
  const colors = weatherColors(useTheme().resolvedTheme === 'dark')
  return (
    <section
      aria-label="Local weather"
      className="rounded-2xl border bg-gradient-to-b from-sky-500/10 to-background px-4 py-3 tabular-nums"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Local weather</h3>
          <p className="break-words text-xs text-muted-foreground">{location}</p>
        </div>
        <WeatherInfo />
      </div>
      {info ? (
        <>
          <div className="my-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <ConditionIcon large icon={info.icon} color={colors.icons[info.icon]} />
            <strong className="text-3xl font-semibold tracking-tight">{info.temperature}</strong>
            <div className="min-w-0">
              <p className="text-sm font-semibold">{info.condition}</p>
              <p className="text-xs text-muted-foreground">{info.feels}</p>
            </div>
          </div>
          <div className="flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs">
            <span className="font-medium">
              <span style={{ color: colors.high }}>H {info.high}</span>{' '}
              <span style={{ color: colors.low }}>L {info.low}</span>
            </span>
            <span className="flex items-center gap-1">
              <Droplets aria-hidden className="size-3.5" color={colors.water} />
              {info.humidity}
            </span>
            <span className="flex items-center gap-1">
              <Sunset aria-hidden className="size-3.5" color={colors.sunset} />
              {info.sunset}
            </span>
          </div>
          {info.days.length > 0 && (
            <div className="mt-3 grid grid-cols-3 divide-x border-t pt-3">
              {info.days.map((day) => {
                return (
                  <div key={day.date} className="flex min-w-0 flex-col items-center gap-1 px-1 text-center text-xs">
                    <strong className="font-semibold">{day.day}</strong>
                    <ConditionIcon icon={day.icon} color={colors.icons[day.icon]} />
                    <span className="mb-auto break-words">{day.condition}</span>
                    <span className="space-x-1.5 text-sm font-semibold">
                      <span style={{ color: colors.high }}>
                        <span className="sr-only">High </span>
                        {day.high}
                      </span>
                      <span style={{ color: colors.low }}>
                        <span className="sr-only">Low </span>
                        {day.low}
                      </span>
                    </span>
                    <span className="text-muted-foreground">{day.precip}</span>
                  </div>
                )
              })}
            </div>
          )}
          <p className="mt-3 text-center text-xs text-muted-foreground">{info.time}</p>
        </>
      ) : error ? (
        <div className="mt-2" role="status">
          {error}{' '}
          <Button size="sm" variant="outline" onClick={retry}>
            Retry
          </Button>
        </div>
      ) : (
        <p role="status">Loading forecast…</p>
      )}
    </section>
  )
}
