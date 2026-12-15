import type { ComponentType } from 'react';
import { ResponsivePseudoScatterPlot } from './week-01/ResponsivePseudoScatterPlot';
import { LoadAndDisplayTheDataset } from './week-02/LoadAndDisplayTheDataset';
import { EnhanceTheDisplay } from './week-03/EnhanceTheDisplay';
import { EnhanceTheDisplayMore } from './week-04/EnhanceTheDisplayMore';
import { AddTooltipHover } from './week-05/AddTooltipHover';
import { Spillover as SpilloverOld } from './week-06/Spillover';
import GlobeView from './week-07/GlobeView.jsx';
import { Spillover as SpilloverOld1 } from './week-08/Spillover';
import { Spillover as SpilloverOld2 } from './week-10/Spillover';
import { Spillover as SpilloverOld3 } from './week-11/Spillover';
import { Spillover as SpilloverOld4 } from './week-12/Spillover';
import { Spillover } from './week-14/Spillover';

export interface Assignment {
  id: string;
  name: string;
  component: ComponentType;
}

export const assignments: Assignment[] = [
  {
    id: '1',
    name: 'Week 1',
    component: ResponsivePseudoScatterPlot,
  },
  {
    id: '2',
    name: 'Week 2',
    component: LoadAndDisplayTheDataset,
  },
  {
    id: '3',
    name: 'Week 3',
    component: EnhanceTheDisplay,
  },
  {
    id: '4',
    name: 'Week 4',
    component: EnhanceTheDisplayMore,
  },
  {
    id: '5',
    name: 'Week 5',
    component: AddTooltipHover,
  },
  {
    id: '6',
    name: 'Week 6',
    component: SpilloverOld,
  },
  {
    id: '7',
    name: 'Week 7',
    component: GlobeView,
  },
  {
    id: '8',
    name: 'Week 8',
    component: SpilloverOld1,
  },
  {
    id: '10',
    name: 'Week 10',
    component: SpilloverOld2,
  },
  {
    id: '11',
    name: 'Week 11',
    component: SpilloverOld3,
  },
  {
    id: '12',
    name: 'Week 12',
    component: SpilloverOld4,
  },
  {
    id: '13',
    name: 'Week 13',
    component: Spillover,
  },
];

export const assignmentsMap = new Map(assignments.map((ex) => [ex.id, ex]));

export const defaultAssignment = '1';
