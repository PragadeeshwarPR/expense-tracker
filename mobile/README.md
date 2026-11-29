# Expense Tracker

> **Note:** this is the original Expo prototype (on-device SQLite). The main product is now the web app in `../web` with the API in `../server`. Run commands below from this `mobile/` directory.

A mobile expense tracker built with [Expo](https://expo.dev) (SDK 58), React Native and TypeScript.
All data is stored on-device in SQLite — no account or backend required.

## Features

- Add, edit and delete expenses (amount, category, note, date)
- Monthly view grouped by day, with daily and monthly totals
- Summary tab with spending breakdown by category
- Light and dark mode

## Getting started

```bash
npm install
npm start
```

Then scan the QR code with Expo Go (Android) or the Camera app (iOS), or press `a` / `i` to open an emulator.

## Project structure

```
src/
  app/                  Expo Router routes (each file is a screen)
    _layout.tsx         Root stack + SQLite provider
    (tabs)/index.tsx    Expenses list
    (tabs)/summary.tsx  Category breakdown
    expense/new.tsx     Add expense (modal)
    expense/[id].tsx    Edit / delete expense (modal)
  components/           Shared UI (ExpenseForm, MonthSwitcher)
  db/expenses.ts        Schema migrations and queries
  lib/                  Categories, formatting helpers, theme
```

Amounts are stored as integer cents; dates as `YYYY-MM-DD` strings.

## Checks

```bash
npm run typecheck
```
