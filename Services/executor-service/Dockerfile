#   docker build -f Services/executor-service/Dockerfile -t executor-service .
#   docker run --env-file Services/executor-service/.env -p 8082:8082 executor-service

# ---------- Build stage ----------
FROM maven:3.9-eclipse-temurin-21 AS builder

WORKDIR /workspace

# Shared domain engine, installed into the local Maven repo (same step as order-service)
COPY Services/shared-libs/domain-engine/pom.xml domain-engine/pom.xml
RUN mvn -B -f domain-engine/pom.xml dependency:go-offline

COPY Services/shared-libs/domain-engine/src domain-engine/src
RUN mvn -B -f domain-engine/pom.xml clean install -Dmaven.test.skip=true

# Trade executor
COPY Services/executor-service/pom.xml trade-executor/pom.xml
RUN mvn -B -f trade-executor/pom.xml dependency:go-offline

COPY Services/executor-service/src trade-executor/src
RUN mvn -B -f trade-executor/pom.xml clean package -Dmaven.test.skip=true

# ---------- Runtime stage ----------
FROM eclipse-temurin:21-jre

WORKDIR /app

COPY --from=builder /workspace/trade-executor/target/trade-executor-1.0.0.jar app.jar

# application.yml imports file:.env; the real values come from the
# environment (docker run --env-file / compose), so the file only has to exist.
RUN touch .env

USER ubuntu

EXPOSE 8082

ENTRYPOINT ["java", "-jar", "app.jar"]
