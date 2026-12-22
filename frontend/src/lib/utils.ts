import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** A folder or a file inside a folder, with the separator of its path. */
export const joinPath = (folder: string, name: string) => folder.replace(/[\\/]+$/, "") + (folder.includes("\\") ? "\\" : "/") + name
