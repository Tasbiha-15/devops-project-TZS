# Lab 12: Configuration and Secrets

**Roll number:** 23-NTU-CS-FL-1190  
**Team:** TZS

## 1. Final files

### k8s/site.yaml

```yaml
# k8s/site.yaml — the app: a Deployment keeps the copies, a Service names them.
apiVersion: apps/v1
kind: Deployment
metadata:
  name: site
spec:
  replicas: 2
  selector:
    matchLabels: { app: site }
  template:                       # the Pod to copy
    metadata:
      labels: { app: site }       # must match the selector above
    spec:
      containers:
        - name: app
          image: devops-site:1.4.0
          ports:
            - containerPort: 3000
          envFrom:                      # every key becomes a variable
            - configMapRef: { name: site-config }
          env:
            - name: DB_PASSWORD         # must come before DB_URL, which uses it
              valueFrom:
                secretKeyRef: { name: site-db, key: DB_PASSWORD }
            - name: DB_URL
              value: postgres://site:$(DB_PASSWORD)@db:5432/site
          readinessProbe:
            httpGet: { path: /health, port: 3000 }
            periodSeconds: 5
          livenessProbe:
            httpGet: { path: /health, port: 3000 }
            periodSeconds: 5
            failureThreshold: 3
          resources:
            requests: { cpu: 100m, memory: 64Mi }
            limits: { cpu: 500m, memory: 128Mi }
---
apiVersion: v1
kind: Service
metadata:
  name: site                      # the DNS name inside the cluster
spec:
  selector: { app: site }
  ports:
    - port: 80                    # what clients use
      targetPort: 3000            # what the container listens on
```

### k8s/staging.yaml

```yaml
# k8s/staging.yaml — everything that makes staging different, except its password.
apiVersion: v1
kind: Namespace
metadata:
  name: staging
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: site-config
  namespace: staging
data:                       # every value is a string
  APP_ENV: staging
  BANNER: "STAGING - reset every Friday"
```

### k8s/production.yaml

```yaml
# k8s/production.yaml — everything that makes production different, except its password.
apiVersion: v1
kind: Namespace
metadata:
  name: production
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: site-config
  namespace: production
data:                       # every value is a string
  APP_ENV: production
  BANNER: "Welcome to the course site"
```

## 2. git status before the .gitignore fix

The fix was already on main, so I temporarily restored the old `.env` pattern to reproduce this output, then restored the file.

```
 M .gitignore
 M k8s/staging.yaml
?? .env.production
?? .env.staging
?? notes-3.2.txt
?? notes-4.1.txt
?? notes-final-compose.yaml
?? notes-final-nginx.conf
```

A single `git add -A` would have committed both database passwords, and after a push I would have had to rotate them.

## 3. Outputs

Tests: 31 of 31 passed. Version: 1.4.0.

### 3.4 One image, two environments

```
NS           POD                     IMAGE
production   site-64d5dc6c58-4jtgc   sha256:817db5de0fdf1dd00bec6afa62f88d6212f16676d67703d5929b72181db5e69c
production   site-64d5dc6c58-ktklm   sha256:817db5de0fdf1dd00bec6afa62f88d6212f16676d67703d5929b72181db5e69c
staging      site-64d5dc6c58-5mnt9   sha256:817db5de0fdf1dd00bec6afa62f88d6212f16676d67703d5929b72181db5e69c
staging      site-64d5dc6c58-cvch9   sha256:817db5de0fdf1dd00bec6afa62f88d6212f16676d67703d5929b72181db5e69c

{"status":"ok","version":"1.4.0","env":"staging"}
<p><strong>STAGING - test data, safe to break</strong></p>
{"status":"ok","version":"1.4.0","env":"production"}
<p><strong>Welcome to the course site</strong></p>
```

Separate data (three requests in staging, one in production):

```
{"visits":1,"served_by":"site-64d5dc6c58-5mnt9"}
{"visits":2,"served_by":"site-64d5dc6c58-cvch9"}
{"visits":3,"served_by":"site-64d5dc6c58-cvch9"}
{"visits":1,"served_by":"site-64d5dc6c58-ktklm"}
```

### 4.1 Prediction table

| Where | Prediction | What I saw |
|---|---|---|
| Home page (variable) | Old | Old: STAGING - test data, safe to break |
| printenv BANNER in peek (variable) | Old | Old: STAGING - test data, safe to break |
| /config/BANNER in peek (file) | New | New: STAGING - reset every Friday |

After `kubectl rollout restart`, staging showed the new banner and production was unchanged.

### 4.3 Missing ConfigMap

```
configmap "site-config" deleted from staging namespace
{"status":"ok","version":"1.4.0","env":"staging"}

NAME                   READY   STATUS                       RESTARTS   AGE
db-68fbcfdb6d-96c6s    1/1     Running                      0          6m16s
peek                   1/1     Running                      0          6m16s
site-cb8c599d7-47jlq   0/1     CreateContainerConfigError   0          14s
site-cb8c599d7-bwtgc   0/1     CreateContainerConfigError   0          14s
  Warning  Failed     6s (x13 over 2m36s)  kubelet   Error: configmap "site-config" not found
```

After `kubectl apply -f k8s/staging.yaml`, with no restart:

```
configmap/site-config created
deployment "site" successfully rolled out
site-cb8c599d7-47jlq   1/1     Running   0          3m35s
site-cb8c599d7-bwtgc   1/1     Running   0          3m35s
{"status":"ok","version":"1.4.0","env":"staging"}
```

The running Pods already had their variables, so only the replacement Pods failed.

### 5.2 Password rotation

```
Before:  {"visits":4,"served_by":"site-cb8c599d7-47jlq"}
ALTER ROLE
During:  wget: server returned error: HTTP/1.1 500 Internal Server Error
After:   {"visits":5,"served_by":"site-5dbf494d4-phz7c"}
```

I changed the password in the database first, then replaced the Secret and restarted the app. The count continued, so no data was lost.

### 6 Secret checker

```
Run 1:  clean: 3 value(s) checked against 124 commits
        exit code: 0

Run 2:  FOUND  DB_PASSWORD from .env.decoy is in commit(s): 0bbc741 476c213
        exit code: 1

Run 3:  clean: 3 value(s) checked against 124 commits
        exit code: 0
```

**Why ls and the checker disagreed:** `ls` shows only the files in the current folder, but the checker searches every commit on every branch. Deleting the file added a new commit and left the earlier one in history.

Run 3 is clean only because the decoy branch was never pushed. After a push, the safe order is to rotate first and tidy the history second.

## 4. Request to production from staging

`http://site.production/health` returned `{"status":"ok","version":"1.4.0","env":"production"}`. A namespace separates names, not network traffic. Blocking this needs a NetworkPolicy or a separate cluster.

## 5. Pull request

https://github.com/Tasbiha-15/devops-project-TZS/pull/43

## 8.1 Short answers

**1. Where does each value belong?**

| Value | Place | Reason |
|---|---|---|
| Banner | ConfigMap | It differs between environments and is not secret |
| SMS API key | Secret | Anyone who has it can send messages at our cost |
| Readiness probe path | site.yaml | It is the same in every environment |
| Staging database address | site.yaml | Here it is `db` in both, resolved within each namespace. If the addresses differed, it would go in a ConfigMap |
| The number 404 | Code | It is a fixed HTTP status, not a setting |

**2. Why was the banner old but the file new?** A process receives its environment variables once, when it starts. Kubernetes refreshes mounted ConfigMap files periodically, so `/config/BANNER` changed, although a program must read the file again to notice.

**3. Why not two images?** The image tested in staging would not be the image running in production, so testing would not prove that the production build works.

**4. Why is a delayed failure worse, and how to find it earlier?** The cause is no longer fresh in anyone's mind, and the failure may appear during an unrelated restart or an incident. A rolling restart in staging after every configuration change would expose it early. Comparing the cluster with the files in Git (`kubectl diff`) would also show a missing ConfigMap.

**5. "It is in a Kubernetes Secret, so it is encrypted."** A Secret's value is only base64-encoded, which anyone can reverse, and by default it is stored unencrypted in etcd. Encryption at rest must be switched on separately, and anyone allowed to read the Secret can still see the password.

**6. Rotating without a gap.** Create a second database user with the same rights, update the Secret and the user name in `DB_URL` to use it, and do a rolling restart. Both users work during the rollout; afterwards, disable login for the old one.

**7. Five copies in production, two in staging.** Options are two copies of site.yaml, running `kubectl scale` by hand, or a tool such as Kustomize or Helm. I would choose Kustomize: one shared base with a small replica setting for each environment, all recorded in Git. A manual scale can be overwritten by the next apply.

**8. Would my semester project gain from Vault?** Not at its present small scale. The deciding constraint is operational capacity: Vault is another critical service that the team would have to run, secure and keep available.

I used the team's k8s/ folder, not the fallback folder.
