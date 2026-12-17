import type { AchievementBadge, FollowEdge, Friendship, Post, UserPublic } from '../types';

interface ComputeAchievementsInput {
  userId: string;
  posts: Post[];
  friendships: Friendship[];
  follows: FollowEdge[];
}

export function computeUserAchievements({
  userId,
  posts,
  friendships,
  follows,
}: ComputeAchievementsInput): AchievementBadge[] {
  const userPosts = posts.filter((post) => post.authorId === userId);
  const videoPostsCount = userPosts.filter((post) => post.mediaType === 'video' || Boolean(post.videoURL)).length;
  const totalLikesReceived = userPosts.reduce((sum, post) => sum + (post.likesCount || 0), 0);
  const totalCommentsReceived = userPosts.reduce((sum, post) => sum + (post.commentsCount || 0), 0);
  const totalSharesReceived = userPosts.reduce((sum, post) => sum + (post.sharesCount || 0), 0);
  const totalViewsReceived = userPosts.reduce((sum, post) => sum + (post.viewsCount || 0), 0);
  const acceptedFriendsCount = friendships.filter(
    (item) => item.status === 'accepted' && item.users.includes(userId)
  ).length;
  const followersCount = follows.filter((edge) => edge.followingId === userId).length;

  const activeProgress = userPosts.length + totalCommentsReceived;
  const creatorProgress = userPosts.length + videoPostsCount * 2;
  const popularProgress = totalLikesReceived + Math.floor(totalViewsReceived / 10);
  const communityProgress = acceptedFriendsCount + followersCount + totalSharesReceived;

  return [
    {
      id: 'active_member',
      titleBn: 'অ্যাক্টিভ মেম্বার',
      titleEn: 'Active Member',
      descriptionBn: 'কমিউনিটিতে নিয়মিত পোস্ট ও আলোচনায় সক্রিয় অংশগ্রহণ',
      descriptionEn: 'Regularly shares posts and engages with community discussions',
      earned: activeProgress >= 3,
      progress: Math.min(activeProgress, 3),
      target: 3,
      accent: 'blue',
    },
    {
      id: 'top_creator',
      titleBn: 'টপ ক্রিয়েটর',
      titleEn: 'Top Creator',
      descriptionBn: 'মূল কনটেন্ট, ছবি বা রিলস ভিডিও তৈরি করে এগিয়ে থাকা',
      descriptionEn: 'Publishes original posts, photography, or Reels videos',
      earned: creatorProgress >= 5,
      progress: Math.min(creatorProgress, 5),
      target: 5,
      accent: 'royal',
    },
    {
      id: 'popular_member',
      titleBn: 'পপুলার মেম্বার',
      titleEn: 'Popular Member',
      descriptionBn: 'কমিউনিটি থেকে রিঅ্যাকশন ও ভিউ অর্জন',
      descriptionEn: 'Earns appreciation through likes and video views',
      earned: popularProgress >= 10,
      progress: Math.min(popularProgress, 10),
      target: 10,
      accent: 'amber',
    },
    {
      id: 'community_star',
      titleBn: 'কমিউনিটি স্টার',
      titleEn: 'Community Star',
      descriptionBn: 'বন্ধু, ফলোয়ার ও শেয়ারের মাধ্যমে নেটওয়ার্ক গড়ে তোলা',
      descriptionEn: 'Builds meaningful connections across friends and followers',
      earned: communityProgress >= 5,
      progress: Math.min(communityProgress, 5),
      target: 5,
      accent: 'emerald',
    },
  ];
}

export function getMutualConnectionsForUser(
  currentUserId: string,
  targetUserId: string,
  myFriendIds: Set<string>,
  follows: FollowEdge[],
  allUsersMap: Map<string, UserPublic>
): { count: number; users: UserPublic[] } {
  if (!currentUserId || !targetUserId || currentUserId === targetUserId) {
    return { count: 0, users: [] };
  }

  // Build follow sets for both current user and target user using public follow edges
  const myFollowGraphIds = new Set<string>(myFriendIds);
  const targetFollowGraphIds = new Set<string>();

  for (const edge of follows) {
    if (edge.followerId === currentUserId) {
      myFollowGraphIds.add(edge.followingId);
    } else if (edge.followingId === currentUserId) {
      myFollowGraphIds.add(edge.followerId);
    }

    if (edge.followerId === targetUserId) {
      targetFollowGraphIds.add(edge.followingId);
    } else if (edge.followingId === targetUserId) {
      targetFollowGraphIds.add(edge.followerId);
    }
  }

  const mutualIds: string[] = [];
  for (const candidateId of targetFollowGraphIds) {
    if (candidateId === currentUserId || candidateId === targetUserId) continue;
    if (myFollowGraphIds.has(candidateId)) {
      mutualIds.push(candidateId);
    }
  }

  const users = mutualIds
    .map((uid) => allUsersMap.get(uid))
    .filter((user): user is UserPublic => Boolean(user));

  return {
    count: mutualIds.length,
    users,
  };
}
