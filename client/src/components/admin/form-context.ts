import { createContext } from 'react'

/** Problems found on the last save attempt, by field id. */
export const FormErrors = createContext<Record<string, string>>({})
/** Counts the uploads that are running, with 1 and -1. The form cannot be saved until they are done. */
export const FormUploads = createContext<(change: number) => void>(() => {})
