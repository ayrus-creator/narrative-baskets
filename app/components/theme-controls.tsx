import { memo } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { fonts, palette } from '@/components/theme'
import { HEAT_FILTERS, THEME_SORTS, type HeatFilter, type ThemeSort } from '@/lib/themes'

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      hitSlop={4}
      style={{
        minHeight: 36,
        justifyContent: 'center',
        paddingHorizontal: 14,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: on ? palette.crimsonInk : 'rgba(255,255,255,0.16)',
        backgroundColor: on ? 'rgba(209,2,22,0.22)' : 'transparent',
      }}
    >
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
          <Chip key={f.id} label={`${f.label} ${counts[f.id]}`} on={filter === f.id} onPress={() => onFilter(f.id)} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ color: palette.text2, fontFamily: fonts.body, fontSize: 13 }}>Sort</Text>
        {THEME_SORTS.map((s) => (
          <Chip key={s.id} label={s.label} on={sort === s.id} onPress={() => onSort(s.id)} />
        ))}
      </View>
    </View>
  )
})
