import type { BenchmarkCase } from '../types';

/**
 * Held-out notes: written after the rules engine, never used to tune it. The 25 benchmark
 * notes shaped the rules (some plot names are hard-coded), so these give the honest number
 * for what a budget phone with no signal can read on its own.
 */
export const HELD_OUT_CASES: BenchmarkCase[] = [
  { id: 'ho-01', regionTag: 'West Africa', input: 'I spray Cypercot for my okra near the river yesterday', expectedProductId: 'cypermethrin', expectedCrop: 'okra', expectedPlot: 'near the river', expectedDateOffsetDays: -1, difficulty: 'regional_brand' },
  { id: 'ho-02', regionTag: 'West Africa', input: 'Used Karate for garden egg behind the house 3 days ago', expectedProductId: 'lambda-cyhalothrin', expectedCrop: 'garden egg', expectedPlot: 'behind the house', expectedDateOffsetDays: -3, difficulty: 'regional_brand' },
  { id: 'ho-03', regionTag: 'Global', input: 'Sprayed Decis on cabbage in Plot 7 on Monday', expectedProductId: 'deltamethrin', expectedCrop: 'cabbage', expectedPlot: 'Plot 7', expectedDateOffsetDays: -6, difficulty: 'relative_date' },
  { id: 'ho-04', regionTag: 'Global', input: 'Mancozeb on the onions, Block C, today', expectedProductId: 'mancozeb', expectedCrop: 'onion', expectedPlot: 'Block C', expectedDateOffsetDays: 0, difficulty: 'standard' },
  { id: 'ho-05', regionTag: 'Global', input: 'Kocide on tomatoes in the greenhouse this morning', expectedProductId: 'copper-hydroxide', expectedCrop: 'tomato', expectedPlot: 'greenhouse', expectedDateOffsetDays: 0, difficulty: 'standard' },
  { id: 'ho-06', regionTag: 'Global', input: 'confidor for the watermelon field 2 two days ago', expectedProductId: 'imidacloprid', expectedCrop: 'watermelon', expectedPlot: 'field 2', expectedDateOffsetDays: -2, difficulty: 'standard' },
  { id: 'ho-07', regionTag: 'Global', input: 'sprayed amistar on cucumbers tunnel 3 yesterday', expectedProductId: 'azoxystrobin', expectedCrop: 'cucumber', expectedPlot: 'tunnel 3', expectedDateOffsetDays: -1, difficulty: 'standard' },
  { id: 'ho-08', regionTag: 'Global · typo', input: 'appled dithane m45 on potatos lower field yesterdy', expectedProductId: 'mancozeb', expectedCrop: 'potato', expectedPlot: 'lower field', expectedDateOffsetDays: -1, difficulty: 'typo' },
  { id: 'ho-09', regionTag: 'Global · typo', input: 'sprayed ridomill on pepper plot B 5 days ago', expectedProductId: 'metalaxyl-mancozeb', expectedCrop: 'pepper', expectedPlot: 'plot B', expectedDateOffsetDays: -5, difficulty: 'typo' },
  { id: 'ho-10', regionTag: 'Spanish', input: 'Apliqué Amistar en pepinos, invernadero 2, hoy', expectedProductId: 'azoxystrobin', expectedCrop: 'cucumber', expectedPlot: 'invernadero 2', expectedDateOffsetDays: 0, difficulty: 'multilingual' },
  { id: 'ho-11', regionTag: 'Spanish', input: 'Ayer fumigué con Decis el tomate del Lote 9', expectedProductId: 'deltamethrin', expectedCrop: 'tomato', expectedPlot: 'Lote 9', expectedDateOffsetDays: -1, difficulty: 'multilingual' },
  { id: 'ho-12', regionTag: 'French', input: "Traité les pommes de terre avec Ridomil, parcelle 4, aujourd'hui", expectedProductId: 'metalaxyl-mancozeb', expectedCrop: 'potato', expectedPlot: 'parcelle 4', expectedDateOffsetDays: 0, difficulty: 'multilingual' },
  { id: 'ho-13', regionTag: 'Global', input: 'Glyphosate along maize field edges, North Farm, a week ago', expectedProductId: 'glyphosate', expectedCrop: 'maize', expectedPlot: 'North Farm', expectedDateOffsetDays: -7, difficulty: 'relative_date' },
  { id: 'ho-14', regionTag: 'Global', input: 'Put Tracer on cabbages Bed 4 four days ago', expectedProductId: 'spinosad', expectedCrop: 'cabbage', expectedPlot: 'Bed 4', expectedDateOffsetDays: -4, difficulty: 'relative_date' },
  { id: 'ho-15', regionTag: 'Global', input: 'Abamectin on strawberries, Tunnel 1, yesterday', expectedProductId: 'abamectin', expectedCrop: 'strawberry', expectedPlot: 'Tunnel 1', expectedDateOffsetDays: -1, difficulty: 'standard' },
  { id: 'ho-16', regionTag: 'Global', input: 'Sprayed Rogor on beans at Hilltop 10 days ago', expectedProductId: 'dimethoate', expectedCrop: 'beans', expectedPlot: 'Hilltop', expectedDateOffsetDays: -10, difficulty: 'relative_date' },
  { id: 'ho-17', regionTag: 'Unknown product', input: 'Sprayed neem oil on tomatoes Plot 3 yesterday', expectedProductId: null, expectedCrop: 'tomato', expectedPlot: 'Plot 3', expectedDateOffsetDays: -1, expectCloudEscalation: true, difficulty: 'complex_escalate' },
  { id: 'ho-18', regionTag: 'Unknown product', input: 'used the blue bottle on pepper by the shed yesterday', expectedProductId: null, expectedCrop: 'pepper', expectedPlot: 'by the shed', expectedDateOffsetDays: -1, expectCloudEscalation: true, difficulty: 'complex_escalate' },
  { id: 'ho-19', regionTag: 'Tank mix', input: 'Mixed Decis with Kocide for tomatoes Block 2 today', expectedProductId: 'deltamethrin', expectedCrop: 'tomato', expectedPlot: 'Block 2', expectedDateOffsetDays: 0, expectCloudEscalation: true, difficulty: 'complex_escalate' },
  { id: 'ho-20', regionTag: 'West Africa', input: 'I don spray Lambda for cowpea farm yesterday', expectedProductId: 'lambda-cyhalothrin', expectedCrop: 'cowpea', expectedPlot: 'farm', expectedDateOffsetDays: -1, difficulty: 'regional_brand' },
];
