/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Gettysburg College brand palette: https://www.gettysburg.edu/brand-guide/visual-style
      colors: {
        gburg: {
          blue: '#043371',
          orange: '#CC4E00',
          sky: '#8fdbff',
          sand: '#f3ebe2',
          ink: '#222222',
          gray: '#747474',
        },
      },
      fontFamily: {
        // The college's digital typefaces (files in public/fonts, declared in index.css):
        // ITC Avant Garde for headings and UI, Mrs Eaves for reading text.
        sans: ['"ITC Avant Garde Pro"', '"Century Gothic"', 'Futura', 'Helvetica', 'Arial', 'sans-serif'],
        serif: ['"Mrs Eaves"', 'Georgia', 'serif'],
        // Plain text the student types or reads at a glance (their messages, the input, the
        // subtitle). Avant Garde only ships in bold, and gettysburg.edu uses Helvetica here too.
        ui: ['"Helvetica Neue"', 'Helvetica', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
