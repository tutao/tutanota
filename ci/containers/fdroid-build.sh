#!/bin/env bash

build_app () {
	# needs to be either of: de.tutao.tutanota, de.tutao.calendar, de.tutao.drive
	PACKAGE="$1"

  set -x;
	set -e pipefail;

	echo "PWD is: $PWD"
	echo "Building latest $PACKAGE"
  VERCODE=$(grep CurrentVersionCode "metadata/${PACKAGE}.yml" | awk '{print $2}')
  echo "Version: $VERCODE"

  # get all those good env vars that we need (like $fdroidserver and $home_vagrant)
  source /etc/profile.d/bsenv.sh;

  echo "PATH is: $PATH"
  echo "sudo is at: $(which sudo)"
  echo "I am: $(whoami); on: $(hostname)"
  echo "PWD is: $PWD"

#FIXME
  #if [ $PACKAGE = "de.tutao.calendar" ]; then
  	#echo "OK, launching shell"
  	#sh
  #fi

  # PYTHONPATH is needed to find the plugins, we need fetchsrclibs.
  export fdroid="sudo --preserve-env --user vagrant
      env PATH=$fdroidserver:$PATH
      env PYTHONPATH=$fdroidserver:$fdroidserver/examples
      env PYTHONUNBUFFERED=true
      env TERM=$TERM
      env HOME=$home_vagrant
      fdroid";

  # We move the data we need into vagrant home. There are some guards against just running in the data repo.
  if [ ! -e $home_vagrant/srclibs ]; then
  	ln -s $PWD/srclibs/ $home_vagrant/srclibs;
  fi
  mkdir -p $home_vagrant/metadata;
  cp "metadata/${PACKAGE}.yml" $home_vagrant/metadata/;

  # Start the build in home dir.
  cd $home_vagrant;

  # This will fetch rustup for us but not actually install anything.
  $fdroid fetchsrclibs "${PACKAGE}:$VERCODE" --verbose;
  # Run the actual build.
  $fdroid build --verbose --test --on-server --no-tarball ${PACKAGE}:$VERCODE;

  # TODO: It seems that we cannot re-use this function to build more Tuta apps in the same container/script sequentially.
  #
  # This is mostly caused by /usr/bin/sudo not being there any more after running "$fdroid build ..."
  # It is completely beyond me how this is even possible permission-wise (as build runs under vagrant user),
  # and also how sudo gets deleted in the first place. It is *not* a PATH issue, the binary is really gone.
  # But only after invoking the last command in this function. It is there on every previous step.
  #
  # This is why for now, this script can only build a single app. You are welcome to fix this (and tell me how you did).
  # -- martin, december 2026
}

echo -n "Please choose which app to build [mail|calendar|drive|exit]: "
read -r app

if [[ $app = "mail" ]]
then
	build_app "de.tutao.tutanota"
elif [[ $app = "calendar" ]]
then
	build_app "de.tutao.calendar"
elif [[ $app = "drive" ]]
  then
  	build_app "de.tutao.drive"
fi
