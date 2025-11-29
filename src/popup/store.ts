import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';

type PopupStoreState = { [key: string]: never };

const store: StoreApi<PopupStoreState> = createStore<PopupStoreState>(() => ({}));

export type RootState = PopupStoreState;
export type AppDispatch = () => void;

export default store;

