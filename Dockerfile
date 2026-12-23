FROM node:24-bookworm-slim AS web
WORKDIR /web
COPY src/frontend/package*.json ./
RUN npm ci
COPY src/frontend .
RUN npm run build
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/backend/backend.csproj .
RUN dotnet restore
COPY src/backend .
RUN dotnet publish --no-restore -c Release -o /out
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out .
COPY --from=web /web/dist wwwroot
RUN mkdir /keys && chown app /keys
USER app
ENTRYPOINT ["dotnet","backend.dll"]
