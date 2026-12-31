# Containers for the build

you can build and run this container locally with podman.
You're going to have to do this as root unless you have rootless containers set up:

* building the image:
  ``` podman build -t linux-build:latest --network=host -f linux-build.dockerfile --format docker --squash```
* run a bash shell in the container:
  ```podman run -ti --name=linux-build linux-build:latest /bin/bash```
* remove the container:
  ```podman rm linux-build```
* remove the image:
  ```podman image rm linux-build:latest```

## F-Droid container

* building the f-droid container image (inside the tutanota repo root):
  ```
  podman build -t fdroid --network=host -f ci/containers/fdroid-build.dockerfile
  ```
* check out the metadata repo at https://gitlab.com/fdroid/fdroiddata.git
* run the f-droid build (inside the metadata repo root):
  ```
  podman run --rm -v $(pwd):/repo -v /opt/android-sdk:/opt/android-sdk -e ANDROID_HOME:/opt/android-sdk fdroid
  ```
  This is just to test that the build runs through. If you want ot look at the resulting APK you can do the following:
    * run the command above without `--rm`
    * find the container name with `podman container list --all`
    * ideally: commit the container and restart it with another entry point
    * alternatively: `podman export <container_name> -o /tmp/fdroidc.tar`
    * extract the APK out of resulting tar:
      `tar -xvf /tmp/fdroidc.tar home/vagrant/build/de.tutao.tutanota/app-android/app/build/outputs/apk/fdroid/release/tutanota-app-fdroid-release-377.261224.0.apk`
    * sign it:
      `/opt/android-sdk-linux/build-tools/36.0.0/apksigner sign --ks /opt/android-keystore/android.jks --ks-pass pass:<keystore_pass> --ks-key-alias <keystore_key_alias> home/vagrant/build/de.tutao.tutanota/app-android/app/build/outputs/apk/fdroid/release/tutanota-app-fdroid-release-377.261224.0.apk`

**Note:** the container uses the hosts android SDK installation, this means that you have to install all required NDKs
on the host (currently for the app itself and sqlcipher).