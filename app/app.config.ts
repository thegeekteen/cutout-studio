// How the parts of Nuxt UI look here. Colours are in assets/css/schemes.css.
export default defineAppConfig({
  ui: {
    // the ones Nuxt UI shows by itself; nuxt.config.ts packs them into the page
    icons: { close: 'i-tabler-x', check: 'i-tabler-check', loading: 'i-tabler-loader-2', chevronDown: 'i-tabler-chevron-down', chevronRight: 'i-tabler-chevron-right', minus: 'i-tabler-minus' },
    button: {
      slots: { base: 'rounded-[9px] font-semibold justify-center whitespace-nowrap disabled:opacity-45' },
      variants: {
        size: {
          sm: { base: 'min-h-8 px-2.5 py-1 text-[13px] gap-1.5', leadingIcon: 'size-4' },
          md: { base: 'min-h-[38px] max-md:min-h-11 px-3.5 py-1.5 text-[15px]/5 gap-[7px]', leadingIcon: 'size-[18px]' },
          lg: { base: 'min-h-11 px-4 py-2 text-[15px]/5 gap-2', leadingIcon: 'size-5' },
        },
        square: { true: 'aspect-square px-0' },
      },
      compoundVariants: [
        { color: 'neutral', variant: 'soft', class: 'bg-raised ring ring-inset ring-line hover:bg-on active:bg-on' },
        { color: 'neutral', variant: 'ghost', class: 'text-soft hover:text-ink hover:bg-raised' },
      ],
      defaultVariants: { color: 'neutral', variant: 'soft' },
    },
    input: { slots: { root: 'w-full', base: 'min-h-[38px] rounded-[9px] text-[15px]/5' }, defaultVariants: { variant: 'subtle' } },
    textarea: { slots: { root: 'w-full', base: 'rounded-[9px] text-[15px]/5' }, defaultVariants: { variant: 'subtle' } },
    switch: { slots: { label: 'text-[15px]/5 font-normal text-ink' } },
    modal: {
      slots: { content: 'divide-y-0 rounded-2xl', header: 'pb-0 min-h-0 pt-5', body: 'pt-3 sm:pt-3', footer: 'pt-0 sm:pt-0 pb-5', title: 'text-[19px]/6 font-bold wrap-anywhere', description: 'text-[15px]' },
      variants: { overlay: { true: { overlay: 'bg-black/55' } } },
    },
    slideover: { slots: { overlay: 'bg-black/55', content: 'divide-y-0' } },
    dropdownMenu: { slots: { content: 'min-w-48 rounded-xl', item: 'min-h-10 items-center text-[15px] font-semibold', itemLeadingIcon: 'size-[18px]' } },
  },
})
