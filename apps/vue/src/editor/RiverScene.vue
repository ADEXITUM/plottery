<template>
  <svg viewBox="0 0 380 220" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="river-sky" x2="0" y2="1">
        <stop stop-color="#a4caff"/><stop offset=".43" stop-color="#ffedd4"/><stop offset=".55" stop-color="#fbcca7"/>
        <stop offset=".56" stop-color="#c4dbfd"/><stop offset="1" stop-color="#6fa2e1"/>
      </linearGradient>
      <linearGradient id="river-shine" x2="0" y2="1">
        <stop stop-color="#fff8db"/><stop offset="1" stop-color="#fff8db" stop-opacity="0"/>
      </linearGradient>
      <path id="fir" d="M0 0-3 12-1 11-7 21-4 20-10 32-6 30-12 42-7 40-15 54-2 51-2 59H2V51L14 54 7 40 12 42 6 30 10 32 4 20 7 21 1 11 3 12Z"/>
    </defs>
    <path fill="url(#river-sky)" d="M0 0h380v220H0z"/>
    <circle cx="228" cy="82" r="27" fill="#fff9d9"/>
    <path fill="#fffaf0" opacity=".75" d="M70 55q13-5 26-4 20-14 36-2 17-4 24 3l26 3zM277 34q7-4 14-3 7-8 21-2 20 0 25 5Z"/>
    <path fill="#a5b9dd" d="M0 88 55 67 95 86 123 79 153 93 184 86 218 98 271 74 304 91 361 62 380 68V124H0Z"/>
    <path fill="#799bcd" d="M0 94 53 85 115 103 156 97 230 115 270 102 303 95 360 77 380 83V125H0Z"/>
    <path fill="#4b73ae" d="M0 105q55-12 133 6l77 12H0ZM380 97q-55 0-108 21l-42 6h150Z"/>
    <path fill="url(#river-shine)" d="M200 124h54l-9 5 13 3-23 2 26 3-19 3 23 4-20 1 39 6-42 3 18 5-19 4 60 24-143-1 54-16-25-6 33-6-37-4 34-5-25-3 14-4-21-4 25-2-19-3 26-3-31-3Z"/>
    <g fill="none" stroke="#fff6dd" opacity=".83" stroke-linecap="round" stroke-width="1.4">
      <path d="M95 131h52m22 0h23m70 0h36m-177 11h47m57 2h41m-135 10h13m6 0h43m90-10h15m-44 23h55m-114 11h32m47 7h21m-174-19h27"/>
    </g>
    <g fill="#284e87">
      <path d="M0 98 46 115 90 121 119 133 166 138 0 144ZM380 105 341 115 309 132 260 137 380 146Z"/>
      <use href="#fir" v-for="(x,i) in [0,13,28,41,50,62,75,90,100,110,303,316,324,333,345,361,374]" :key="x"
        :transform="'translate('+x+' '+(133-0.085*Math.abs(x-186))+') scale('+(.24+(i*7%9)*.044+Math.max(0,Math.abs(x-185)-90)*.005)+') translate(0 -53)'"/>
    </g>
    <g stroke="#233e69" stroke-width="1.7" stroke-linecap="round" fill="none">
      <path d="M165 39q7 0 10 5 2-6 9-8m4 18q5 0 8 4 2-5 6-6m-53-1q4 0 6 3 1-4 5-5"/>
    </g>
    <g transform="translate(180 158)">
      <path fill="#335788" d="M-6 6h54l-13 3H3Z" opacity=".5"/>
      <path fill="#203e69" d="M0 0h41l-9 6H8Z"/>
      <path fill="#fffbea" d="M19-31V-3H2ZM22-24 36-3H22Z"/>
    </g>
    <path fill="#203e69" d="M0 130 33 150 47 149 74 166 112 170 131 179 71 179 129 189 169 193 221 220H0ZM380 142 352 154 330 155 294 168 357 166 304 188 283 193 248 220H380Z"/>
    <g fill="#172f56">
      <use href="#fir" transform="translate(19 25) scale(2.6)"/><use href="#fir" transform="translate(57 65) scale(2)"/>
      <use href="#fir" transform="translate(80 110) scale(1.3)"/><use href="#fir" transform="translate(368 64) scale(2.5)"/>
      <use href="#fir" transform="translate(337 112) scale(1.5)"/>
      <path d="M0 159 60 170 104 190 114 185 170 205 198 220H0ZM380 172 319 196 285 213 260 220H380Z"/>
    </g>
  </svg>
</template>
