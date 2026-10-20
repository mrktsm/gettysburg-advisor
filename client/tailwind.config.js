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
        // Current gettysburg.edu typography: DM Sans interface/body text
        // and Libre Baskerville serif text, also used for our welcome heading.
        sans: ['"DM Sans"', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        serif: ['"Libre Baskerville"', 'Georgia', 'serif'],
        ui: ['"DM Sans"', '"Helvetica Neue"', 'Arial', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
