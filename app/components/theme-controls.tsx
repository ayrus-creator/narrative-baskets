import { memo, type ReactNode } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { fonts, palette } from '@/components/theme'
import { HEAT_FILTERS, THEME_SORTS, type HeatFilter, type ThemeSort } from '@/lib/themes'

/** A tiny drawing of each band's body, for its chip. */
const BodyIcon = memo(function BodyIcon({ band }: { band: HeatFilter }) {
  const s = 14
  const c = s / 2
  if (band === 'all')
    return (
      <Svg width={s} height={s}>
        <Circle cx={c} cy={c} r={3} fill="#FFC062" />
        <Circle cx={c} cy={c} r={5.6} stroke="#DCD7D7" strokeOpacity={0.7} strokeWidth={1} fill="none" />
      </Svg>
    )
  if (band === 'giant')
    return (
      <Svg width={s} height={s}>
        <Path
          d={Array.from({ length: 8 }, (_, i) => {
            const a = (i / 8) * Math.PI * 2
            return `M${c + Math.cos(a) * 4.6} ${c + Math.sin(a) * 4.6}L${c + Math.cos(a) * 6.8} ${c + Math.sin(a) * 6.8}`
          }).join('')}
          stroke="#FFD27A"
          strokeWidth={1.2}
          strokeLinecap="round"
        />
        <Circle cx={c} cy={c} r={4.2} fill="#FFF1C4" />
      </Svg>
    )
  if (band === 'sun')
    return (
      <Svg width={s} height={s}>
        <Circle cx={c} cy={c} r={6} fill="#FFB45C" opacity={0.35} />
        <Circle cx={c} cy={c} r={4.2} fill="#FFC062" />
      </Svg>
    )
  if (band === 'cooling')
    return (
      <Svg width={s} height={s}>
        <Circle cx={c} cy={c} r={3.4} fill="#E2562C" />
      </Svg>
    )
  return (
    <Svg width={s} height={s}>
      <Circle cx={c} cy={c} r={3.6} fill="#62768C" />
      <Circle cx={c} cy={c} r={3.6} stroke="#D8ECFF" strokeOpacity={0.6} strokeWidth={0.8} fill="none" />
    </Svg>
  )
})

function Chip({ label, on, onPress, icon }: { label: string; on: boolean; onPress: () => void; icon?: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      hitSlop={4}
      style={{
        minHeight: 36,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: on ? palette.crimsonInk : 'rgba(255,255,255,0.16)',
        backgroundColor: on ? 'rgba(209,2,22,0.22)' : 'transparent',
      }}
    >
      {icon}
      <Text style={{ color: on ? palette.text : palette.text2, fontFamily: fonts.bodySemi, fontSize: 13 }}>
        {label}
      </Text>
    </Pressable>
  )
}

/** Explore's heat filter chips (with counts) and sort chips. Plain views: nothing animates. */
export const ThemeControls = memo(function ThemeControls({
  counts,
  filter,
  sort,
  onFilter,
  onSort,
}: {
  counts: Record<HeatFilter, number>
  filter: HeatFilter
  sort: ThemeSort
  onFilter: (f: HeatFilter) => void
  onSort: (s: ThemeSort) => void
}) {
  return (
    <View style={{ gap: 8 }} testID="theme-controls">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {HEAT_FILTERS.map((f) => (
          <Chip
            key={f.id}
            label={`${f.label} ${counts[f.id]}`}
            icon={<BodyIcon band={f.id} />}
            on={filter === f.id}
            onPress={() => onFilter(f.id)}
          />
        ))}
      </ScrollView>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, alignItems: 'center' }}
      >
        <Text style={{ color: palette.text2, fontFamily: fonts.body, fontSize: 13 }}>Sort</Text>
        {THEME_SORTS.map((s) => (
          <Chip key={s.id} label={s.label} on={sort === s.id} onPress={() => onSort(s.id)} />
        ))}
      </ScrollView>
    </View>
  )
})
