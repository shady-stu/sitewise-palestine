FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html ./
COPY src ./src
COPY public ./public
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:26-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=7860
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
# The chat runs the page's own lookups on the same data.
COPY src ./src
COPY public/palestine ./public/palestine
COPY public/palestine-map/places.json public/palestine-map/labels.geojson ./public/palestine-map/
USER node
EXPOSE 7860
CMD ["node", "server/app.js"]
